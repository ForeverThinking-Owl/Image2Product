// Only reject separated boxes. Keep contact and near-contact for exact OCCT checks.
const tolerance=1e-6
export function mayIntersect(a,b) {
  for (let i=0;i<3;i++) if (a[i+3]+tolerance<b[i] || b[i+3]+tolerance<a[i]) return false
  return true
}

// Sweep along the axis with the smallest average relative span. Stream dense
// candidate sets so memory stays linear even when every box overlaps.
export function* candidatePairs(rows) {
  if (rows.length<2) return
  let axis=0,best=Infinity
  for (let i=0;i<3;i++) {
    let lo=Infinity,hi=-Infinity,sum=0
    for (const {bounds_mm:b} of rows) {
      lo=Math.min(lo,b[i])
      hi=Math.max(hi,b[i+3])
      sum+=b[i+3]-b[i]
    }
    const score=sum/(hi-lo)
    if (score<best) { axis=i; best=score }
  }
  const sorted=rows.toSorted((a,b)=>a.bounds_mm[axis]-b.bounds_mm[axis])
  for (const [i,a] of sorted.entries()) {
    const end=a.bounds_mm[axis+3]+tolerance
    for (let j=i+1;j<sorted.length;j++) {
      const b=sorted[j]
      if (b.bounds_mm[axis]>end) break
      if (mayIntersect(a.bounds_mm,b.bounds_mm)) yield [a,b]
    }
  }
}
