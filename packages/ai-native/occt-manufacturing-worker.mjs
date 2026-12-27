// Isolated OCCT WASM worker for Manufacturing Intelligence (M1).
// Reuses the repository's pinned replicad-opencascadejs@1.2.1 without recompiling WASM.
// Verified runtime bindings:
// - BRepOffsetAPI_DraftAngle, BRepOffsetAPI_MakeThickSolid (via NCollection_List_TopoDS_Shape),
// - BRepFilletAPI_MakeFillet, BRepFilletAPI_MakeChamfer, BRepAlgoAPI_Splitter (via NCollection_List_TopoDS_Shape),
// - BRepAlgoAPI_Cut, BRepAlgoAPI_Section, BRepAdaptor_Surface.
import { parentPort, workerData } from 'node:worker_threads'
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const offlineEngine = new URL('../../skills/image2product/scripts/offline/replicad_single.cjs', import.meta.url)
const enginePath = existsSync(offlineEngine) ? fileURLToPath(offlineEngine) : 'replicad-opencascadejs'

const r4 = v => (Number.isFinite(v) ? +v.toFixed(4) : 0)
const norm3 = v => {
  const m = Math.hypot(v[0], v[1], v[2])
  return m > 1e-12 ? [v[0] / m, v[1] / m, v[2] / m] : [0, 0, 0]
}
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

function getOcHelpers(oc) {
  const progress = () => new oc.Message_ProgressRange()
  const statusDone = oc.IFSelect_ReturnStatus.IFSelect_RetDone

  function children(shape, kind) {
    const it = new oc.TopExp_Explorer(shape, oc.TopAbs_ShapeEnum['TopAbs_' + kind])
    const items = []
    for (; it.More(); it.Next()) items.push(it.Current())
    return items
  }

  function mass(shape, surface = false) {
    const p = new oc.GProp_GProps()
    if (surface) oc.BRepGProp.SurfaceProperties(shape, p, false, false)
    else oc.BRepGProp.VolumeProperties(shape, p, true, false, false)
    return p.Mass()
  }

  function surfaceTypeName(t) {
    const st = oc.GeomAbs_SurfaceType
    if (t === st.GeomAbs_Plane) return 'PLANE'
    if (t === st.GeomAbs_Cylinder) return 'CYLINDER'
    if (t === st.GeomAbs_Cone) return 'CONE'
    if (t === st.GeomAbs_Sphere) return 'SPHERE'
    if (t === st.GeomAbs_Torus) return 'TORUS'
    if (t === st.GeomAbs_BezierSurface) return 'BEZIER'
    if (t === st.GeomAbs_BSplineSurface) return 'BSPLINE'
    if (t === st.GeomAbs_SurfaceOfRevolution) return 'REVOLUTION'
    if (t === st.GeomAbs_SurfaceOfExtrusion) return 'EXTRUSION'
    if (t === st.GeomAbs_OffsetSurface) return 'OFFSET'
    return 'OTHER'
  }

  function sampleFaceOutwardNormal(face, uFrac = 0.5, vFrac = 0.5) {
    const f = oc.TopoDS.Face(face)
    const surf = new oc.BRepAdaptor_Surface(f, true)
    const u0 = surf.FirstUParameter(), u1 = surf.LastUParameter()
    const v0 = surf.FirstVParameter(), v1 = surf.LastVParameter()
    const u = u0 + (u1 - u0) * uFrac
    const v = v0 + (v1 - v0) * vFrac
    const p = new oc.gp_Pnt(), du = new oc.gp_Vec(), dv = new oc.gp_Vec()
    surf.D1(u, v, p, du, dv)
    const cross = du.Crossed(dv)
    const sign = f.Orientation() === oc.TopAbs_Orientation.TopAbs_REVERSED ? -1 : 1
    const n = norm3([cross.X() * sign, cross.Y() * sign, cross.Z() * sign])
    return {
      point: [p.X(), p.Y(), p.Z()],
      normal: n,
      surface_type: surfaceTypeName(surf.GetType()),
      surf
    }
  }

  function shapeToStep(shape) {
    const writer = new oc.STEPControl_Writer()
    if (writer.Transfer(shape, oc.STEPControl_StepModelType.STEPControl_AsIs, true, progress()) !== statusDone) {
      throw new Error('STEP_TRANSFER_FAILED')
    }
    if (writer.Write('mfg_part.step') !== statusDone) {
      throw new Error('STEP_WRITE_FAILED')
    }
    const raw = Buffer.from(oc.FS.readFile('mfg_part.step')).toString('latin1')
    return Buffer.from(
      raw.replace(/(FILE_NAME\s*\(\s*'[^']*'\s*,\s*')\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/, (_, prefix) => prefix + '2000-01-01T00:00:00'),
      'latin1'
    )
  }

  function inspectSolidShape(shape, { meshDeflection = 0.08, angularDeflection = 0.25, sectionPlanes = [], sampleGrid = 3 } = {}) {
    const isValid = new oc.BRepCheck_Analyzer(shape).IsValid()
    const shells = children(shape, 'SHELL')
    const isClosed = shells.length > 0 && shells.every(sh => oc.BRep_Tool.IsClosed(sh))
    const volume_mm3 = mass(shape, false)
    const area_mm2 = mass(shape, true)

    new oc.BRepMesh_IncrementalMesh(shape, meshDeflection, false, angularDeflection, false)

    const rawFaces = children(shape, 'FACE')
    const faces = []
    const positions = []
    const triNormals = []
    const triFaceIds = []
    let minX = Infinity, minY = Infinity, minZ = Infinity
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity

    // Map edge key -> adjacent planar faces for concave internal corner detection (CNC)
    const edgeAdjacency = new Map()
    const roundKey = p => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)},${Math.round(p[2] * 100)}`

    for (let fi = 0; fi < rawFaces.length; fi++) {
      const f = oc.TopoDS.Face(rawFaces[fi])
      const faceId = `F${fi}`
      const surf = new oc.BRepAdaptor_Surface(f, true)
      const stype = surfaceTypeName(surf.GetType())
      const area = mass(f, true)
      const sign = f.Orientation() === oc.TopAbs_Orientation.TopAbs_REVERSED ? -1 : 1

      let cylinder_radius_mm = null
      let cylinder_axis = null
      let cone_half_angle_deg = null
      let is_concave_cylinder = null
      if (stype === 'CYLINDER') {
        try {
          const cyl = surf.Cylinder()
          cylinder_radius_mm = r4(cyl.Radius())
          const ax = cyl.Axis().Direction()
          cylinder_axis = norm3([ax.X(), ax.Y(), ax.Z()])
          // Evaluate outward normal vs radial vector from cylinder axis to determine concave (internal fillet/hole) vs convex
          const uMid = (surf.FirstUParameter() + surf.LastUParameter()) / 2
          const vMid = (surf.FirstVParameter() + surf.LastVParameter()) / 2
          const p = new oc.gp_Pnt(), du = new oc.gp_Vec(), dv = new oc.gp_Vec()
          surf.D1(uMid, vMid, p, du, dv)
          const cross = du.Crossed(dv)
          const nOut = norm3([cross.X() * sign, cross.Y() * sign, cross.Z() * sign])
          const loc = cyl.Axis().Location()
          const rel = [p.X() - loc.X(), p.Y() - loc.Y(), p.Z() - loc.Z()]
          const axDot = dot3(rel, cylinder_axis)
          const radialOut = norm3([
            rel[0] - cylinder_axis[0] * axDot,
            rel[1] - cylinder_axis[1] * axDot,
            rel[2] - cylinder_axis[2] * axDot
          ])
          // If outward solid normal points toward the cylinder axis (dot < 0), it is an internal concave fillet or bore
          is_concave_cylinder = dot3(nOut, radialOut) < -0.5
        } catch {
          cylinder_radius_mm = null
        }
      } else if (stype === 'CONE') {
        try {
          cone_half_angle_deg = r4((Math.abs(surf.Cone().SemiAngle()) * 180) / Math.PI)
        } catch {
          cone_half_angle_deg = null
        }
      }

      // Sample exact B-Rep surface points & outward normals via BRepAdaptor_Surface.D1
      const u0 = surf.FirstUParameter(), u1 = surf.LastUParameter()
      const v0 = surf.FirstVParameter(), v1 = surf.LastVParameter()
      const samples = []
      const gridN = stype === 'PLANE' ? 1 : Math.max(2, sampleGrid)
      for (let iu = 0; iu < gridN; iu++) {
        const uf = gridN === 1 ? 0.5 : (iu + 0.5) / gridN
        for (let iv = 0; iv < gridN; iv++) {
          const vf = gridN === 1 ? 0.5 : (iv + 0.5) / gridN
          const u = u0 + (u1 - u0) * uf
          const v = v0 + (v1 - v0) * vf
          const p = new oc.gp_Pnt(), du = new oc.gp_Vec(), dv = new oc.gp_Vec()
          surf.D1(u, v, p, du, dv)
          const cross = du.Crossed(dv)
          const n = norm3([cross.X() * sign, cross.Y() * sign, cross.Z() * sign])
          if (Math.hypot(n[0], n[1], n[2]) > 0.5) {
            samples.push({
              point: [r4(p.X()), r4(p.Y()), r4(p.Z())],
              normal: [r4(n[0]), r4(n[1]), r4(n[2])]
            })
          }
        }
      }

      // Extract triangulation for this face
      const loc = new oc.TopLoc_Location()
      const mesh = oc.BRep_Tool.Triangulation(f, loc, 0)
      let fMinX = Infinity, fMinY = Infinity, fMinZ = Infinity
      let fMaxX = -Infinity, fMaxY = -Infinity, fMaxZ = -Infinity
      let triCount = 0
      const faceCentroidAcc = [0, 0, 0]
      let faceNormalAcc = [0, 0, 0]
      let faceAreaAcc = 0

      if (mesh && mesh.NbTriangles() > 0) {
        const order = f.Orientation() === oc.TopAbs_Orientation.TopAbs_REVERSED ? [1, 3, 2] : [1, 2, 3]
        const tr = loc.Transformation()
        const nb = mesh.NbTriangles()
        for (let ti = 1; ti <= nb; ti++) {
          const tri = mesh.Triangle(ti)
          const pts = []
          for (const j of order) {
            const pt = mesh.Node(tri.Value(j)).Transformed(tr)
            const x = pt.X(), y = pt.Y(), z = pt.Z()
            pts.push([x, y, z])
            if (x < fMinX) fMinX = x; if (x > fMaxX) fMaxX = x
            if (y < fMinY) fMinY = y; if (y > fMaxY) fMaxY = y
            if (z < fMinZ) fMinZ = z; if (z > fMaxZ) fMaxZ = z
            if (x < minX) minX = x; if (x > maxX) maxX = x
            if (y < minY) minY = y; if (y > maxY) maxY = y
            if (z < minZ) minZ = z; if (z > maxZ) maxZ = z
          }
          const e1 = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]]
          const e2 = [pts[2][0] - pts[0][0], pts[2][1] - pts[0][1], pts[2][2] - pts[0][2]]
          const cr = [
            e1[1] * e2[2] - e1[2] * e2[1],
            e1[2] * e2[0] - e1[0] * e2[2],
            e1[0] * e2[1] - e1[1] * e2[0]
          ]
          const tArea = 0.5 * Math.hypot(cr[0], cr[1], cr[2])
          if (tArea < 1e-10) continue
          const tn = norm3(cr)
          positions.push(
            pts[0][0], pts[0][1], pts[0][2],
            pts[1][0], pts[1][1], pts[1][2],
            pts[2][0], pts[2][1], pts[2][2]
          )
          triNormals.push(tn[0], tn[1], tn[2])
          triFaceIds.push(fi)
          triCount++
          const cx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3
          const cy = (pts[0][1] + pts[1][1] + pts[2][1]) / 3
          const cz = (pts[0][2] + pts[1][2] + pts[2][2]) / 3
          faceCentroidAcc[0] += cx * tArea
          faceCentroidAcc[1] += cy * tArea
          faceCentroidAcc[2] += cz * tArea
          faceNormalAcc[0] += tn[0] * tArea
          faceNormalAcc[1] += tn[1] * tArea
          faceNormalAcc[2] += tn[2] * tArea
          faceAreaAcc += tArea
        }
      }

      const centroid = faceAreaAcc > 1e-9
        ? [r4(faceCentroidAcc[0] / faceAreaAcc), r4(faceCentroidAcc[1] / faceAreaAcc), r4(faceCentroidAcc[2] / faceAreaAcc)]
        : samples[0]?.point ?? [0, 0, 0]
      const avgNormal = faceAreaAcc > 1e-9 ? norm3(faceNormalAcc) : (samples[0]?.normal ?? [0, 0, 1])

      // Track straight edges of planar faces to detect sharp concave edges (radius = 0)
      if (stype === 'PLANE') {
        for (const eShape of children(f, 'EDGE')) {
          const verts = children(eShape, 'VERTEX')
          if (verts.length < 2) continue
          const pA = oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(verts[0]))
          const pB = oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(verts[verts.length - 1]))
          const a = [pA.X(), pA.Y(), pA.Z()]
          const b = [pB.X(), pB.Y(), pB.Z()]
          const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
          if (len < 0.05) continue
          const kA = roundKey(a), kB = roundKey(b)
          const key = kA < kB ? `${kA}|${kB}` : `${kB}|${kA}`
          if (!edgeAdjacency.has(key)) {
            edgeAdjacency.set(key, { p0: a, p1: b, length_mm: r4(len), faces: [] })
          }
          edgeAdjacency.get(key).faces.push({ face_id: faceId, normal: avgNormal, centroid })
        }
      }

      faces.push({
        face_index: fi,
        face_id: faceId,
        surface_type: stype,
        area_mm2: r4(area),
        tri_count: triCount,
        centroid,
        normal: [r4(avgNormal[0]), r4(avgNormal[1]), r4(avgNormal[2])],
        bbox_mm: Number.isFinite(fMinX)
          ? { min: [r4(fMinX), r4(fMinY), r4(fMinZ)], max: [r4(fMaxX), r4(fMaxY), r4(fMaxZ)] }
          : null,
        cylinder_radius_mm,
        cylinder_axis: cylinder_axis ? cylinder_axis.map(r4) : null,
        is_concave_cylinder,
        cone_half_angle_deg,
        samples
      })
    }

    // Identify sharp concave planar edges (adjacent planes meeting at an internal corner)
    const sharpConcaveEdges = []
    for (const edge of edgeAdjacency.values()) {
      if (edge.faces.length !== 2) continue
      const [fa, fb] = edge.faces
      const d = dot3(fa.normal, fb.normal)
      if (d > 0.99 || d < -0.99) continue // coplanar or antiparallel
      const mid = [
        (edge.p0[0] + edge.p1[0]) / 2,
        (edge.p0[1] + edge.p1[1]) / 2,
        (edge.p0[2] + edge.p1[2]) / 2
      ]
      // Vector from edge midpoint into face B centroid; if dot(v_into_b, normal_a) > 0, the solid wraps around an interior corner -> CONCAVE!
      const intoB = [fb.centroid[0] - mid[0], fb.centroid[1] - mid[1], fb.centroid[2] - mid[2]]
      const intoA = [fa.centroid[0] - mid[0], fa.centroid[1] - mid[1], fa.centroid[2] - mid[2]]
      const cA = dot3(intoB, fa.normal)
      const cB = dot3(intoA, fb.normal)
      if (cA > 1e-3 && cB > 1e-3) {
        const dir = norm3([edge.p1[0] - edge.p0[0], edge.p1[1] - edge.p0[1], edge.p1[2] - edge.p0[2]])
        const angleDeg = r4((Math.acos(Math.max(-1, Math.min(1, d))) * 180) / Math.PI)
        sharpConcaveEdges.push({
          faces: [fa.face_id, fb.face_id],
          p0: edge.p0.map(r4),
          p1: edge.p1.map(r4),
          direction: dir.map(r4),
          length_mm: edge.length_mm,
          dihedral_angle_deg: angleDeg
        })
      }
    }

    // Evaluate optional BRepAlgoAPI_Section cross-sections (used for Aluminum Extrusion continuity)
    const sections = []
    for (const sp of sectionPlanes) {
      const pln = new oc.gp_Pln(new oc.gp_Pnt(...sp.origin), new oc.gp_Dir(...sp.normal))
      const secShape = new oc.BRepAlgoAPI_Section(shape, pln, true).Shape()
      const secEdges = children(secShape, 'EDGE')
      let sMinX = Infinity, sMinY = Infinity, sMinZ = Infinity
      let sMaxX = -Infinity, sMaxY = -Infinity, sMaxZ = -Infinity
      let perimeter = 0
      for (const e of secEdges) {
        const props = new oc.GProp_GProps()
        oc.BRepGProp.LinearProperties(e, props, false, false)
        perimeter += props.Mass()
        for (const v of children(e, 'VERTEX')) {
          const p = oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(v))
          if (p.X() < sMinX) sMinX = p.X(); if (p.X() > sMaxX) sMaxX = p.X()
          if (p.Y() < sMinY) sMinY = p.Y(); if (p.Y() > sMaxY) sMaxY = p.Y()
          if (p.Z() < sMinZ) sMinZ = p.Z(); if (p.Z() > sMaxZ) sMaxZ = p.Z()
        }
      }
      // Compute planar section area via face projection if possible (using common with large thin slab or face area)
      let sectionArea = null
      try {
        const facePln = new oc.BRepBuilderAPI_MakeFace(pln, -2000, 2000, -2000, 2000).Face()
        const commonFace = new oc.BRepAlgoAPI_Common(shape, facePln).Shape()
        sectionArea = r4(mass(commonFace, true))
      } catch {
        sectionArea = null
      }
      sections.push({
        label: sp.label ?? null,
        origin: sp.origin,
        normal: sp.normal,
        edge_count: secEdges.length,
        perimeter_mm: r4(perimeter),
        area_mm2: sectionArea,
        bbox_mm: Number.isFinite(sMinX)
          ? { min: [r4(sMinX), r4(sMinY), r4(sMinZ)], max: [r4(sMaxX), r4(sMaxY), r4(sMaxZ)] }
          : null
      })
    }

    return {
      is_valid: isValid,
      is_closed: isClosed,
      volume_mm3: r4(volume_mm3),
      area_mm2: r4(area_mm2),
      bounds_mm: Number.isFinite(minX)
        ? [r4(minX), r4(minY), r4(minZ), r4(maxX), r4(maxY), r4(maxZ)]
        : null,
      bbox_mm: Number.isFinite(minX)
        ? {
            min: [r4(minX), r4(minY), r4(minZ)],
            max: [r4(maxX), r4(maxY), r4(maxZ)],
            size: [r4(maxX - minX), r4(maxY - minY), r4(maxZ - minZ)]
          }
        : null,
      face_count: faces.length,
      faces,
      sharp_concave_edges: sharpConcaveEdges,
      sections,
      mesh: {
        triangle_count: triFaceIds.length,
        positions: new Float64Array(positions),
        normals: new Float64Array(triNormals),
        face_ids: new Int32Array(triFaceIds)
      }
    }
  }

  return { progress, statusDone, children, mass, sampleFaceOutwardNormal, shapeToStep, inspectSolidShape }
}

/**
 * Runtime verification probe of all 8 OCCT WASM APIs required in M1.
 */
function runProbe(oc) {
  const { progress, children, mass, sampleFaceOutwardNormal } = getOcHelpers(oc)
  const box = new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(0, 0, 0), 60, 40, 20).Shape()
  const boxFaces = children(box, 'FACE').map(f => oc.TopoDS.Face(f))
  const boxEdges = children(box, 'EDGE').map(e => oc.TopoDS.Edge(e))
  const results = {}

  // 1. BRepAdaptor_Surface
  try {
    const info = sampleFaceOutwardNormal(boxFaces[0])
    results.BRepAdaptor_Surface = {
      available: true,
      verified_runtime: true,
      binding_notes: 'BRepAdaptor_Surface(face, true) + D1(u,v,p,du,dv) + TopAbs_Orientation sign',
      sample_normal: info.normal.map(r4),
      surface_type: info.surface_type
    }
  } catch (e) {
    results.BRepAdaptor_Surface = { available: false, verified_runtime: false, error: String(e.message || e) }
  }

  // 2. BRepOffsetAPI_DraftAngle
  try {
    const draft = new oc.BRepOffsetAPI_DraftAngle(box)
    const dir = new oc.gp_Dir(0, 0, 1)
    const neutral = new oc.gp_Pln(new oc.gp_Pnt(0, 0, 0), dir)
    let draftedFaces = 0
    for (const f of boxFaces) {
      const info = sampleFaceOutwardNormal(f)
      if (Math.abs(info.normal[2]) < 0.01) {
        draft.Add(f, dir, (2.0 * Math.PI) / 180, neutral, true)
        draftedFaces++
      }
    }
    draft.Build(progress())
    const sh = draft.Shape()
    results.BRepOffsetAPI_DraftAngle = {
      available: true,
      verified_runtime: draft.IsDone() && new oc.BRepCheck_Analyzer(sh).IsValid(),
      binding_notes: 'BRepOffsetAPI_DraftAngle(shape) + Add(face, gp_Dir, rad, gp_Pln, true) + Build(progress)',
      drafted_faces: draftedFaces,
      volume_before_mm3: 48000,
      volume_after_mm3: r4(mass(sh))
    }
  } catch (e) {
    results.BRepOffsetAPI_DraftAngle = { available: false, verified_runtime: false, error: String(e.message || e) }
  }

  // 3. BRepOffsetAPI_MakeThickSolid
  try {
    const list = new oc.NCollection_List_TopoDS_Shape()
    const topFace = boxFaces.find(f => Math.abs(sampleFaceOutwardNormal(f).point[2] - 20) < 1e-4)
    list.Append(topFace)
    const thick = new oc.BRepOffsetAPI_MakeThickSolid()
    thick.MakeThickSolidByJoin(
      box,
      list,
      -2.0,
      1e-3,
      oc.BRepOffset_Mode.BRepOffset_Skin,
      false,
      false,
      oc.GeomAbs_JoinType.GeomAbs_Arc,
      false,
      progress()
    )
    const sh = thick.Shape()
    results.BRepOffsetAPI_MakeThickSolid = {
      available: true,
      verified_runtime: thick.IsDone() && new oc.BRepCheck_Analyzer(sh).IsValid(),
      binding_notes: 'Requires NCollection_List_TopoDS_Shape (TopTools_ListOfShape typedef is not exported) + MakeThickSolidByJoin',
      shell_volume_mm3: r4(mass(sh)),
      expected_volume_mm3: 11712
    }
  } catch (e) {
    results.BRepOffsetAPI_MakeThickSolid = { available: false, verified_runtime: false, error: String(e.message || e) }
  }

  // 4. BRepFilletAPI_MakeFillet
  try {
    const fil = new oc.BRepFilletAPI_MakeFillet(box, oc.ChFi3d_FilletShape.ChFi3d_Rational)
    fil.Add(2.0, boxEdges[0])
    fil.Build(progress())
    const sh = fil.Shape()
    results.BRepFilletAPI_MakeFillet = {
      available: true,
      verified_runtime: fil.IsDone() && new oc.BRepCheck_Analyzer(sh).IsValid(),
      binding_notes: 'BRepFilletAPI_MakeFillet(shape, ChFi3d_Rational) + Add(radius, edge) + Build(progress)',
      volume_after_mm3: r4(mass(sh))
    }
  } catch (e) {
    results.BRepFilletAPI_MakeFillet = { available: false, verified_runtime: false, error: String(e.message || e) }
  }

  // 5. BRepFilletAPI_MakeChamfer
  try {
    const ch = new oc.BRepFilletAPI_MakeChamfer(box)
    ch.Add(1.5, boxEdges[0])
    ch.Build(progress())
    const sh = ch.Shape()
    results.BRepFilletAPI_MakeChamfer = {
      available: true,
      verified_runtime: ch.IsDone() && new oc.BRepCheck_Analyzer(sh).IsValid(),
      binding_notes: 'BRepFilletAPI_MakeChamfer(shape) + Add(dist, edge) + Build(progress)',
      volume_after_mm3: r4(mass(sh))
    }
  } catch (e) {
    results.BRepFilletAPI_MakeChamfer = { available: false, verified_runtime: false, error: String(e.message || e) }
  }

  // 6. BRepAlgoAPI_Splitter
  try {
    const sp = new oc.BRepAlgoAPI_Splitter()
    const args = new oc.NCollection_List_TopoDS_Shape()
    const tools = new oc.NCollection_List_TopoDS_Shape()
    args.Append(box)
    const plnFace = new oc.BRepBuilderAPI_MakeFace(new oc.gp_Pln(new oc.gp_Pnt(0, 0, 10), new oc.gp_Dir(0, 0, 1)), -100, 100, -100, 100).Face()
    tools.Append(plnFace)
    sp.SetArguments(args)
    sp.SetTools(tools)
    sp.Build(progress())
    const sh = sp.Shape()
    results.BRepAlgoAPI_Splitter = {
      available: true,
      verified_runtime: sp.IsDone() && children(sh, 'SOLID').length === 2,
      binding_notes: 'Requires NCollection_List_TopoDS_Shape for SetArguments & SetTools + Build(progress)',
      split_solids: children(sh, 'SOLID').length
    }
  } catch (e) {
    results.BRepAlgoAPI_Splitter = { available: false, verified_runtime: false, error: String(e.message || e) }
  }

  // 7. BRepAlgoAPI_Cut
  try {
    const cutter = new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(2, 2, 2), 56, 36, 20).Shape()
    const sh = new oc.BRepAlgoAPI_Cut(box, cutter).Shape()
    results.BRepAlgoAPI_Cut = {
      available: true,
      verified_runtime: new oc.BRepCheck_Analyzer(sh).IsValid(),
      binding_notes: 'BRepAlgoAPI_Cut(base, tool).Shape()',
      volume_after_mm3: r4(mass(sh))
    }
  } catch (e) {
    results.BRepAlgoAPI_Cut = { available: false, verified_runtime: false, error: String(e.message || e) }
  }

  // 8. BRepAlgoAPI_Section
  try {
    const pln = new oc.gp_Pln(new oc.gp_Pnt(0, 0, 10), new oc.gp_Dir(0, 0, 1))
    const sh = new oc.BRepAlgoAPI_Section(box, pln, true).Shape()
    results.BRepAlgoAPI_Section = {
      available: true,
      verified_runtime: children(sh, 'EDGE').length === 4,
      binding_notes: 'BRepAlgoAPI_Section(shape, gp_Pln, true).Shape()',
      section_edges: children(sh, 'EDGE').length
    }
  } catch (e) {
    results.BRepAlgoAPI_Section = { available: false, verified_runtime: false, error: String(e.message || e) }
  }

  return {
    engine: 'replicad-opencascadejs@1.2.1',
    toptools_list_of_shape_present: typeof oc.TopTools_ListOfShape === 'function',
    ncollection_list_shape_present: typeof oc.NCollection_List_TopoDS_Shape === 'function',
    all_8_verified: Object.values(results).every(r => r.verified_runtime),
    apis: results
  }
}

/**
 * Build a primitive shape from a declarative descriptor.
 */
function buildPrimitive(oc, spec) {
  const { type = 'box', origin = [0, 0, 0], size = [40, 30, 20] } = spec
  if (type === 'box') {
    return new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(...origin), size[0], size[1], size[2]).Shape()
  }
  if (type === 'cylinder') {
    const axis = spec.axis ?? [0, 0, 1]
    const ax2 = new oc.gp_Ax2(new oc.gp_Pnt(...origin), new oc.gp_Dir(...axis))
    return new oc.BRepPrimAPI_MakeCylinder(ax2, spec.radius, spec.height).Shape()
  }
  if (type === 'polygon_prism') {
    const pts = spec.points // [[x,y], ...]
    const dir = spec.extrude_vec ?? [0, 0, spec.height ?? 20]
    const wire = new oc.BRepBuilderAPI_MakeWire()
    const gpts = pts.map(([x, y]) => new oc.gp_Pnt(origin[0] + x, origin[1] + y, origin[2]))
    for (let i = 0; i < gpts.length; i++) {
      wire.Add(new oc.BRepBuilderAPI_MakeEdge(gpts[i], gpts[(i + 1) % gpts.length]).Edge())
    }
    const face = new oc.BRepBuilderAPI_MakeFace(wire.Wire(), true).Face()
    return new oc.BRepPrimAPI_MakePrism(face, new oc.gp_Vec(...dir)).Shape()
  }
  if (type === 'polygon_prism_y') {
    // Extrude XZ polygon along +Y (handy for sheet metal L-brackets & AM overhang profiles)
    const pts = spec.points // [[x,z], ...]
    const depth = spec.depth ?? 40
    const wire = new oc.BRepBuilderAPI_MakeWire()
    const gpts = pts.map(([x, z]) => new oc.gp_Pnt(origin[0] + x, origin[1], origin[2] + z))
    for (let i = 0; i < gpts.length; i++) {
      wire.Add(new oc.BRepBuilderAPI_MakeEdge(gpts[i], gpts[(i + 1) % gpts.length]).Edge())
    }
    const face = new oc.BRepBuilderAPI_MakeFace(wire.Wire(), true).Face()
    return new oc.BRepPrimAPI_MakePrism(face, new oc.gp_Vec(0, depth, 0)).Shape()
  }
  throw new Error(`UNSUPPORTED_PRIMITIVE_TYPE ${type}`)
}

/**
 * Construct a manufacturing B-Rep solid with optional OCCT draft, shell, fillet, chamfer,
 * boolean additions/cuts, and return full B-Rep inspection + STEP bytes.
 */
function runBuildAndInspect(oc, { spec, sectionPlanes = [], meshDeflection = 0.08 }) {
  const { progress, children, sampleFaceOutwardNormal, shapeToStep, inspectSolidShape } = getOcHelpers(oc)
  let shape = buildPrimitive(oc, spec.base)

  // 1. Apply OCCT BRepOffsetAPI_DraftAngle to vertical side faces before shelling
  if (spec.draft && Number.isFinite(spec.draft.angle_deg) && Math.abs(spec.draft.angle_deg) > 1e-4) {
    const pull = norm3(spec.draft.pull_direction ?? [0, 0, 1])
    const neutralZ = spec.draft.neutral_z ?? (spec.base.origin?.[2] ?? 0)
    const dir = new oc.gp_Dir(...pull)
    const neutral = new oc.gp_Pln(new oc.gp_Pnt(0, 0, neutralZ), dir)
    const draft = new oc.BRepOffsetAPI_DraftAngle(shape)
    let added = 0
    for (const f of children(shape, 'FACE')) {
      const info = sampleFaceOutwardNormal(f)
      if (Math.abs(dot3(info.normal, pull)) < 0.05) {
        draft.Add(oc.TopoDS.Face(f), dir, (spec.draft.angle_deg * Math.PI) / 180, neutral, true)
        added++
      }
    }
    if (added > 0) {
      draft.Build(progress())
      if (!draft.IsDone()) throw new Error('OCCT_DRAFT_ANGLE_FAILED')
      shape = draft.Shape()
    }
  }

  // 2. Apply OCCT BRepFilletAPI_MakeFillet before shelling if requested
  if (spec.outer_fillet_mm && spec.outer_fillet_mm > 0) {
    const fil = new oc.BRepFilletAPI_MakeFillet(shape, oc.ChFi3d_FilletShape.ChFi3d_Rational)
    for (const e of children(shape, 'EDGE')) {
      const verts = children(e, 'VERTEX')
      if (verts.length < 2) continue
      const p0 = oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(verts[0]))
      const p1 = oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(verts[verts.length - 1]))
      const filter = spec.outer_fillet_edges ?? 'vertical'
      const isVertical = Math.abs(p0.X() - p1.X()) < 1e-3 && Math.abs(p0.Y() - p1.Y()) < 1e-3
      if (filter === 'all' || (filter === 'vertical' && isVertical)) {
        fil.Add(spec.outer_fillet_mm, oc.TopoDS.Edge(e))
      }
    }
    fil.Build(progress())
    if (fil.IsDone()) shape = fil.Shape()
  }

  // 3. Apply OCCT BRepOffsetAPI_MakeThickSolid (open thin-walled shell)
  if (spec.shell && Number.isFinite(spec.shell.wall_mm) && spec.shell.wall_mm > 0) {
    const openNormal = norm3(spec.shell.open_face_normal ?? [0, 0, -1])
    const list = new oc.NCollection_List_TopoDS_Shape()
    let openCount = 0
    for (const f of children(shape, 'FACE')) {
      const info = sampleFaceOutwardNormal(f)
      if (dot3(info.normal, openNormal) > 0.95) {
        list.Append(oc.TopoDS.Face(f))
        openCount++
      }
    }
    if (openCount === 0) throw new Error('SHELL_OPEN_FACE_NOT_FOUND')
    const thick = new oc.BRepOffsetAPI_MakeThickSolid()
    thick.MakeThickSolidByJoin(
      shape,
      list,
      -Math.abs(spec.shell.wall_mm),
      1e-3,
      oc.BRepOffset_Mode.BRepOffset_Skin,
      false,
      false,
      oc.GeomAbs_JoinType.GeomAbs_Arc,
      false,
      progress()
    )
    if (!thick.IsDone()) throw new Error('OCCT_MAKE_THICK_SOLID_FAILED')
    shape = thick.Shape()
  }

  // 4. Fuse additions (ribs, bosses, ledges, stepped walls)
  for (const add of spec.additions ?? []) {
    const tool = buildPrimitive(oc, add)
    shape = new oc.BRepAlgoAPI_Fuse(shape, tool).Shape()
  }

  // 5. Cut features (pockets, side holes / undercuts, enclosed cavities)
  for (const cut of spec.cuts ?? []) {
    let tool = buildPrimitive(oc, cut)
    if (cut.vertical_fillet_mm && cut.vertical_fillet_mm > 0) {
      const fil = new oc.BRepFilletAPI_MakeFillet(tool, oc.ChFi3d_FilletShape.ChFi3d_Rational)
      for (const e of children(tool, 'EDGE')) {
        const verts = children(e, 'VERTEX')
        if (verts.length < 2) continue
        const p0 = oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(verts[0]))
        const p1 = oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(verts[verts.length - 1]))
        if (Math.abs(p0.X() - p1.X()) < 1e-3 && Math.abs(p0.Y() - p1.Y()) < 1e-3) {
          fil.Add(cut.vertical_fillet_mm, oc.TopoDS.Edge(e))
        }
      }
      fil.Build(progress())
      if (fil.IsDone()) tool = fil.Shape()
    }
    shape = new oc.BRepAlgoAPI_Cut(shape, tool).Shape()
  }

  // 6. Optional chamfer on edges
  if (spec.chamfer_mm && spec.chamfer_mm > 0) {
    const ch = new oc.BRepFilletAPI_MakeChamfer(shape)
    const edges = children(shape, 'EDGE')
    if (edges.length) {
      ch.Add(spec.chamfer_mm, oc.TopoDS.Edge(edges[0]))
      ch.Build(progress())
      if (ch.IsDone()) shape = ch.Shape()
    }
  }

  // 7. Optional BRepAlgoAPI_Splitter check (e.g. parting split test)
  let split_test = null
  if (spec.split_plane) {
    const sp = new oc.BRepAlgoAPI_Splitter()
    const args = new oc.NCollection_List_TopoDS_Shape()
    const tools = new oc.NCollection_List_TopoDS_Shape()
    args.Append(shape)
    const pln = new oc.gp_Pln(new oc.gp_Pnt(...spec.split_plane.origin), new oc.gp_Dir(...spec.split_plane.normal))
    tools.Append(new oc.BRepBuilderAPI_MakeFace(pln, -500, 500, -500, 500).Face())
    sp.SetArguments(args)
    sp.SetTools(tools)
    sp.Build(progress())
    split_test = {
      is_done: sp.IsDone(),
      resulting_solids: sp.IsDone() ? children(sp.Shape(), 'SOLID').length : 0
    }
  }

  const inspection = inspectSolidShape(shape, { meshDeflection, sectionPlanes })
  const stepBytes = shapeToStep(shape)
  return {
    ...inspection,
    split_test,
    step: Uint8Array.from(stepBytes)
  }
}

/**
 * Read an existing STEP file buffer and inspect one or all B-Rep solids.
 */
function runInspectStep(oc, { stepBytes, solidIndex = null, sectionPlanes = [], meshDeflection = 0.08 }) {
  const { statusDone, inspectSolidShape } = getOcHelpers(oc)
  oc.FS.writeFile('inspect_input.step', Uint8Array.from(stepBytes))
  const reader = new oc.STEPControl_Reader()
  if (reader.ReadFile('inspect_input.step') !== statusDone) throw new Error('STEP_READ_FAILED')
  const roots = reader.TransferRoots()
  const solids = []
  const start = solidIndex !== null ? solidIndex : 0
  const end = solidIndex !== null ? Math.min(roots, solidIndex + 1) : roots
  for (let i = start; i < end; i++) {
    const s = reader.Shape(i + 1)
    solids.push({
      solid_index: i,
      ...inspectSolidShape(s, { meshDeflection, sectionPlanes })
    })
  }
  return { roots, solids }
}

/**
 * Independent ray-vs-triangle intersection count along a ray (origin + t*dir, t > 0)
 * on the STEP-readback triangulated B-Rep mesh. Used to independently verify genuine
 * through-hole penetration (0 hits at hole centers) AND intact unpunched webs (>= 2 hits).
 */
function countRayMeshHits(positions, origin, dir) {
  const EPS = 1e-7
  let hits = 0
  for (let i = 0; i < positions.length; i += 9) {
    const v0x = positions[i], v0y = positions[i + 1], v0z = positions[i + 2]
    const e1x = positions[i + 3] - v0x, e1y = positions[i + 4] - v0y, e1z = positions[i + 5] - v0z
    const e2x = positions[i + 6] - v0x, e2y = positions[i + 7] - v0y, e2z = positions[i + 8] - v0z
    const hx = dir[1] * e2z - dir[2] * e2y
    const hy = dir[2] * e2x - dir[0] * e2z
    const hz = dir[0] * e2y - dir[1] * e2x
    const a = e1x * hx + e1y * hy + e1z * hz
    if (Math.abs(a) < EPS) continue
    const f = 1 / a
    const sx = origin[0] - v0x, sy = origin[1] - v0y, sz = origin[2] - v0z
    const u = f * (sx * hx + sy * hy + sz * hz)
    if (u < -1e-5 || u > 1 + 1e-5) continue
    const qx = sy * e1z - sz * e1y
    const qy = sz * e1x - sx * e1z
    const qz = sx * e1y - sy * e1x
    const v = f * (dir[0] * qx + dir[1] * qy + dir[2] * qz)
    if (v < -1e-5 || u + v > 1 + 1e-5) continue
    const t = f * (e2x * qx + e2y * qy + e2z * qz)
    if (t > EPS) hits++
  }
  return hits
}

/**
 * M2 General Parametric Part Builder:
 * Supports 2D parametric hole arrays (32 / 33 / 64+ real OCCT through-holes via batched
 * TopoDS_Compound boolean cut), real 3D BRepFilletAPI_MakeFillet (with failure diagnostics),
 * and BRepOffsetAPI_MakeThickSolid open shelling, followed by independent STEP round-trip
 * and ray-penetration verification of every target hole AND adjacent unpunched web.
 */
function runBuildParametricPart(oc, { spec, meshDeflection = 0.12 }) {
  const { progress, children, mass, sampleFaceOutwardNormal, shapeToStep, inspectSolidShape, statusDone } = getOcHelpers(oc)
  const MAX_TOTAL_HOLES = 256
  const baseSpec = spec.base ?? { type: 'box', origin: [0, 0, 0], size: [120, 60, 4] }
  const origin = baseSpec.origin ?? [0, 0, 0]
  const size = baseSpec.size ?? [120, 60, 4]

  let shape = buildPrimitive(oc, baseSpec)
  const baseVolume = mass(shape, false)
  const appliedOps = []

  // 1. Optional real 3D BRepFilletAPI_MakeFillet
  let filletReport = null
  if (spec.fillet && Number(spec.fillet.radius_mm) > 0) {
    const r = Number(spec.fillet.radius_mm)
    const selection = spec.fillet.selection ?? 'vertical'
    const minHalf = (selection === 'vertical' ? Math.min(size[0], size[1]) : Math.min(size[0], size[1], size[2])) * 0.49
    if (r >= minHalf) {
      return {
        ok: false,
        error: 'OCCT_FILLET_RADIUS_EXCEEDS_PART_BOUNDS',
        radius_mm: r,
        max_feasible_radius_mm: r4(minHalf),
        preserved_valid_base: true
      }
    }
    try {
      const volBefore = mass(shape, false)
      const fil = new oc.BRepFilletAPI_MakeFillet(shape, oc.ChFi3d_FilletShape.ChFi3d_Rational)
      let edgesSelected = 0
      const seenEdgeKeys = new Set()
      for (const e of children(shape, 'EDGE')) {
        const verts = children(e, 'VERTEX')
        if (verts.length < 2) continue
        const p0 = oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(verts[0]))
        const p1 = oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(verts[verts.length - 1]))
        const k0 = `${Math.round(p0.X() * 100)},${Math.round(p0.Y() * 100)},${Math.round(p0.Z() * 100)}`
        const k1 = `${Math.round(p1.X() * 100)},${Math.round(p1.Y() * 100)},${Math.round(p1.Z() * 100)}`
        const ek = k0 < k1 ? `${k0}|${k1}` : `${k1}|${k0}`
        if (seenEdgeKeys.has(ek)) continue
        const isVertical = Math.abs(p0.X() - p1.X()) < 1e-3 && Math.abs(p0.Y() - p1.Y()) < 1e-3
        const isTop = Math.abs(p0.Z() - (origin[2] + size[2])) < 1e-3 && Math.abs(p1.Z() - (origin[2] + size[2])) < 1e-3
        if (selection === 'all' || (selection === 'vertical' && isVertical) || (selection === 'top' && isTop)) {
          seenEdgeKeys.add(ek)
          fil.Add(r, oc.TopoDS.Edge(e))
          edgesSelected++
        }
      }
      if (edgesSelected === 0) {
        return { ok: false, error: 'OCCT_FILLET_NO_MATCHING_EDGES', selection, preserved_valid_base: true }
      }
      fil.Build(progress())
      if (!fil.IsDone()) {
        return { ok: false, error: 'OCCT_FILLET_BUILD_FAILED', radius_mm: r, selection, edges_selected: edgesSelected, preserved_valid_base: true }
      }
      const nextShape = fil.Shape()
      if (!new oc.BRepCheck_Analyzer(nextShape).IsValid()) {
        return { ok: false, error: 'OCCT_FILLET_INVALID_BREP', radius_mm: r, selection, preserved_valid_base: true }
      }
      const volAfter = mass(nextShape, false)
      shape = nextShape
      filletReport = {
        applied: true,
        selection,
        radius_mm: r,
        edges_selected: edgesSelected,
        volume_before_mm3: r4(volBefore),
        volume_after_mm3: r4(volAfter),
        volume_removed_mm3: r4(volBefore - volAfter)
      }
      appliedOps.push('MakeFillet')
    } catch (err) {
      return {
        ok: false,
        error: 'OCCT_FILLET_EXCEPTION',
        radius_mm: r,
        selection,
        detail: String(err?.message || err),
        preserved_valid_base: true
      }
    }
  }

  // 2. Optional real 3D BRepOffsetAPI_MakeThickSolid open shell
  let shellReport = null
  if (spec.shell && Number(spec.shell.wall_mm) > 0) {
    const wall = Number(spec.shell.wall_mm)
    const minHalf = Math.min(size[0], size[1], size[2]) * 0.48
    if (wall >= minHalf) {
      return {
        ok: false,
        error: 'OCCT_SHELL_WALL_EXCEEDS_PART_BOUNDS',
        wall_mm: wall,
        max_feasible_wall_mm: r4(minHalf),
        preserved_valid_base: true
      }
    }
    try {
      const volBefore = mass(shape, false)
      const openNormal = norm3(spec.shell.open_face_normal ?? [0, 0, -1])
      const list = new oc.NCollection_List_TopoDS_Shape()
      let openCount = 0
      for (const f of children(shape, 'FACE')) {
        const info = sampleFaceOutwardNormal(f)
        if (dot3(info.normal, openNormal) > 0.95) {
          list.Append(oc.TopoDS.Face(f))
          openCount++
        }
      }
      if (openCount === 0) {
        return { ok: false, error: 'OCCT_SHELL_OPEN_FACE_NOT_FOUND', open_face_normal: openNormal, preserved_valid_base: true }
      }
      const thick = new oc.BRepOffsetAPI_MakeThickSolid()
      thick.MakeThickSolidByJoin(
        shape,
        list,
        -Math.abs(wall),
        1e-3,
        oc.BRepOffset_Mode.BRepOffset_Skin,
        false,
        false,
        oc.GeomAbs_JoinType.GeomAbs_Arc,
        false,
        progress()
      )
      if (!thick.IsDone()) {
        return { ok: false, error: 'OCCT_MAKE_THICK_SOLID_FAILED', wall_mm: wall, preserved_valid_base: true }
      }
      const nextShape = thick.Shape()
      if (!new oc.BRepCheck_Analyzer(nextShape).IsValid()) {
        return { ok: false, error: 'OCCT_SHELL_INVALID_BREP', wall_mm: wall, preserved_valid_base: true }
      }
      const volAfter = mass(nextShape, false)
      const expectedBoxShellVol = baseSpec.type === 'box' && !filletReport
        ? size[0] * size[1] * size[2] - (size[0] - 2 * wall) * (size[1] - 2 * wall) * (size[2] - wall)
        : null
      shape = nextShape
      shellReport = {
        applied: true,
        wall_mm: wall,
        open_face_normal: openNormal,
        removed_faces: openCount,
        volume_before_mm3: r4(volBefore),
        volume_after_mm3: r4(volAfter),
        expected_box_shell_vol_mm3: expectedBoxShellVol !== null ? r4(expectedBoxShellVol) : null
      }
      appliedOps.push('MakeThickSolid')
    } catch (err) {
      return { ok: false, error: 'OCCT_SHELL_EXCEPTION', wall_mm: wall, detail: String(err?.message || err), preserved_valid_base: true }
    }
  }

  const holeInstances = []
  const webCheckPoints = []
  let expectedRemovedVol = 0

  // 3a. Optional explicit individual holes (supports arbitrary local x, y, diameter/d, depth, through)
  for (let idx = 0; idx < (spec.holes ?? []).length; idx++) {
    const h = spec.holes[idx]
    const lx = Number(h.x ?? 0)
    const ly = Number(h.y ?? 0)
    const dia = Number(h.diameter ?? h.d ?? h.diameter_mm ?? 6)
    const isThrough = h.through !== false && !(Number.isFinite(Number(h.depth ?? h.depth_mm)) && Number(h.depth ?? h.depth_mm) < size[2] - 1e-6)
    const depth = isThrough ? size[2] : Number(h.depth ?? h.depth_mm ?? size[2])
    if (!(dia > 0 && depth > 0)) {
      return { ok: false, error: 'INVALID_HOLE_PARAMETERS', hole_id: h.id ?? `H${idx + 1}` }
    }
    holeInstances.push({
      instance_id: String(h.id ?? `H${idx + 1}`),
      array_id: 'EXPLICIT_HOLES',
      row: 0,
      col: idx,
      local_xy_mm: [r4(lx), r4(ly)],
      world_xy_mm: [r4(origin[0] + lx), r4(origin[1] + ly)],
      diameter_mm: dia,
      depth_mm: depth,
      through: isThrough
    })
  }

  // 3b. Optional 2D Parametric Hole Arrays (supports 32, 33, 64+ real through-holes with stable instance IDs)

  for (const arr of spec.hole_arrays ?? []) {
    const arrId = String(arr.id || 'ARR')
    const cols = Number(arr.cols ?? 1)
    const rows = Number(arr.rows ?? 1)
    const pitchX = Number(arr.pitch_x ?? 6)
    const pitchY = Number(arr.pitch_y ?? 6)
    const dia = Number(arr.diameter_mm ?? 3)
    const rad = dia / 2
    const minMargin = Number(arr.min_margin_mm ?? 2.0)
    const minWeb = Number(arr.min_web_mm ?? 1.0)
    const ox = Number(arr.origin_2d?.[0] ?? minMargin + rad)
    const oy = Number(arr.origin_2d?.[1] ?? minMargin + rad)
    const depth = arr.through === false ? Number(arr.depth_mm ?? size[2] * 0.5) : size[2]
    const skips = Array.isArray(arr.skip_regions) ? arr.skip_regions : []

    if (!(dia > 0 && cols >= 1 && rows >= 1 && pitchX > 0 && pitchY > 0)) {
      return { ok: false, error: 'INVALID_HOLE_ARRAY_PARAMETERS', array_id: arrId }
    }
    if ((cols > 1 && pitchX - dia < minWeb - 1e-6) || (rows > 1 && pitchY - dia < minWeb - 1e-6)) {
      return {
        ok: false,
        error: 'HOLE_ARRAY_WEB_TOO_THIN',
        array_id: arrId,
        pitch_mm: [pitchX, pitchY],
        diameter_mm: dia,
        min_web_mm: minWeb
      }
    }

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const lx = ox + c * pitchX
        const ly = oy + r * pitchY
        const skipped = skips.some(s => lx >= s.x_min && lx <= s.x_max && ly >= s.y_min && ly <= s.y_max)
        if (skipped) continue
        const edgeMin = Math.min(lx - rad, size[0] - (lx + rad), ly - rad, size[1] - (ly + rad))
        if (edgeMin < minMargin - 1e-6) {
          return {
            ok: false,
            error: 'HOLE_ARRAY_EDGE_MARGIN_VIOLATION',
            array_id: arrId,
            instance_id: `${arrId}_r${r}_c${c}`,
            local_xy_mm: [r4(lx), r4(ly)],
            min_edge_mm: r4(edgeMin),
            required_margin_mm: minMargin
          }
        }
        holeInstances.push({
          instance_id: `${arrId}_r${r}_c${c}`,
          array_id: arrId,
          row: r,
          col: c,
          local_xy_mm: [r4(lx), r4(ly)],
          world_xy_mm: [r4(origin[0] + lx), r4(origin[1] + ly)],
          diameter_mm: dia,
          depth_mm: depth,
          through: arr.through !== false
        })
        if (c < cols - 1) {
          const wx = lx + pitchX / 2
          const wy = ly
          const webSkipped = skips.some(s => wx >= s.x_min && wx <= s.x_max && wy >= s.y_min && wy <= s.y_max)
          if (!webSkipped) webCheckPoints.push([origin[0] + wx, origin[1] + wy])
        }
      }
    }
  }

  if (holeInstances.length > MAX_TOTAL_HOLES) {
    return {
      ok: false,
      error: 'HOLE_ARRAY_RESOURCE_CAP_EXCEEDED',
      requested_holes: holeInstances.length,
      max_allowed_holes: MAX_TOTAL_HOLES
    }
  }

  let arrayReport = null
  if (holeInstances.length > 0) {
    const volBeforeHoles = mass(shape, false)
    const CHUNK_SIZE = 16
    for (let start = 0; start < holeInstances.length; start += CHUNK_SIZE) {
      const slice = holeInstances.slice(start, start + CHUNK_SIZE)
      const group = new oc.TopoDS_Compound()
      const builder = new oc.TopoDS_Builder()
      builder.MakeCompound(group)
      for (const h of slice) {
        const zStart = h.through ? origin[2] - 0.5 : origin[2] + (size[2] - h.depth_mm)
        const cylLen = h.through ? size[2] + 1.0 : h.depth_mm + 0.5
        const ax2 = new oc.gp_Ax2(new oc.gp_Pnt(h.world_xy_mm[0], h.world_xy_mm[1], zStart), new oc.gp_Dir(0, 0, 1))
        builder.Add(group, new oc.BRepPrimAPI_MakeCylinder(ax2, h.diameter_mm / 2, cylLen).Shape())
        expectedRemovedVol += Math.PI * (h.diameter_mm / 2) ** 2 * h.depth_mm
      }
      shape = new oc.BRepAlgoAPI_Cut(shape, group).Shape()
    }
    const volAfterHoles = mass(shape, false)
    const actualRemovedVol = volBeforeHoles - volAfterHoles
    arrayReport = {
      requested_holes: holeInstances.length,
      volume_before_mm3: r4(volBeforeHoles),
      volume_after_mm3: r4(volAfterHoles),
      actual_removed_vol_mm3: r4(actualRemovedVol),
      expected_removed_vol_mm3: r4(expectedRemovedVol),
      volume_error_pct: expectedRemovedVol > 0 ? r4((Math.abs(actualRemovedVol - expectedRemovedVol) / expectedRemovedVol) * 100) : 0
    }
    appliedOps.push(`HoleArray(${holeInstances.length})`)
  }

  // 4. Write STEP AND perform independent STEP round-trip readback & ray-penetration check!
  const stepBytes = shapeToStep(shape)
  oc.FS.writeFile('parametric_roundtrip.step', Uint8Array.from(stepBytes))
  const reader = new oc.STEPControl_Reader()
  const readOk = reader.ReadFile('parametric_roundtrip.step') === statusDone
  const roots = readOk ? reader.TransferRoots() : 0
  if (!readOk || roots < 1) {
    return { ok: false, error: 'STEP_ROUNDTRIP_READBACK_FAILED' }
  }
  const rtShape = reader.Shape(1)
  const rtInspection = inspectSolidShape(rtShape, { meshDeflection })

  // Independent ray-casting verification on STEP-readback triangulated mesh:
  // - Every through-hole center MUST have 0 solid hits (true penetration!)
  // - Every adjacent unpunched web midpoint MUST have >= 2 solid hits (intact material!)
  let holesPenetrated = 0
  let holesBlocked = 0
  let websIntact = 0
  let websMissing = 0
  const zRayStart = origin[2] - 5.0

  if (holeInstances.length > 0 && rtInspection.mesh?.positions?.length) {
    const pos = rtInspection.mesh.positions
    for (const h of holeInstances) {
      if (!h.through) continue
      const hits = countRayMeshHits(pos, [h.world_xy_mm[0], h.world_xy_mm[1], zRayStart], [0, 0, 1])
      if (hits === 0) holesPenetrated++
      else holesBlocked++
    }
    for (const wp of webCheckPoints) {
      const hits = countRayMeshHits(pos, [wp[0], wp[1], zRayStart], [0, 0, 1])
      if (hits >= 2) websIntact++
      else websMissing++
    }
  }

  return {
    ok: rtInspection.is_valid && rtInspection.is_closed && holesBlocked === 0 && websMissing === 0,
    applied_ops: appliedOps,
    base_volume_mm3: r4(baseVolume),
    fillet_report: filletReport,
    shell_report: shellReport,
    hole_array_report: arrayReport
      ? {
          ...arrayReport,
          instance_ids_sample: holeInstances.slice(0, 6).map(h => h.instance_id),
          independent_penetration_check: {
            holes_tested: holeInstances.filter(h => h.through).length,
            holes_penetrated: holesPenetrated,
            holes_blocked: holesBlocked,
            webs_tested: webCheckPoints.length,
            webs_intact: websIntact,
            webs_missing: websMissing,
            passed: holesBlocked === 0 && websMissing === 0
          }
        }
      : null,
    step_roundtrip: {
      read_ok: readOk,
      roots,
      is_valid: rtInspection.is_valid,
      is_closed: rtInspection.is_closed,
      volume_mm3: rtInspection.volume_mm3,
      bounds_mm: rtInspection.bounds_mm,
      face_count: rtInspection.face_count,
      triangle_count: rtInspection.triangle_count
    },
    mesh: rtInspection.mesh,
    step: Uint8Array.from(stepBytes)
  }
}

async function main(data) {
  const oc = await require(enginePath)({ print: () => {}, printErr: () => {} })
  if (data.action === 'probe') return runProbe(oc)
  if (data.action === 'build_and_inspect') return runBuildAndInspect(oc, data)
  if (data.action === 'inspect_step') return runInspectStep(oc, data)
  if (data.action === 'build_parametric_part') return runBuildParametricPart(oc, data)
  throw new Error(`UNKNOWN_OCCT_MFG_ACTION ${data.action}`)
}

main(workerData)
  .then(value => parentPort.postMessage({ value }))
  .catch(err => parentPort.postMessage({ error: String(err?.message || err || 'OCCT_MFG_WORKER_FAILED').slice(0, 300) }))
