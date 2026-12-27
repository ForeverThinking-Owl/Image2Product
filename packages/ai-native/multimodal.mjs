// Local file metadata and host-supplied image observations.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { buildProductIntent, nowIso } from './intent.mjs'

const PNG_SIG = '89504e470d0a1a0a'
const JPEG_SIG = 'ffd8ff'
const MAX_IMAGE_BYTES = 12 * 1024 * 1024

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

function parsePngDimensions(buf) {
  if (buf.length < 24 || buf.subarray(0, 8).toString('hex') !== PNG_SIG) return null
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), mime: 'image/png' }
}

function parseJpegDimensions(buf) {
  if (buf.length < 4 || buf.subarray(0, 3).toString('hex') !== JPEG_SIG) return null
  let offset = 2
  while (offset + 8 < buf.length) {
    if (buf[offset] !== 0xff) break
    const marker = buf[offset + 1]
    const len = buf.readUInt16BE(offset + 2)
    if (marker >= 0xc0 && marker <= 0xc3 && offset + 9 <= buf.length) {
      return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7), mime: 'image/jpeg' }
    }
    if (len < 2) break
    offset += 2 + len
  }
  return { width: null, height: null, mime: 'image/jpeg' }
}

/**
 * Deterministic local raster inspector (always available offline).
 * Extracts objective pixel geometry, aspect ratio, and dominant brightness/color cues
 * using @napi-rs/canvas when available, without fabricating semantic product guesses.
 */
export async function inspectImageLocally(imagePath, bytes = null) {
  bytes ??= await readFile(imagePath)
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) {
    throw new Error('INVALID_IMAGE_SIZE')
  }
  const png = parsePngDimensions(bytes)
  const jpeg = png ? null : parseJpegDimensions(bytes)
  const meta = png ?? jpeg
  if (!meta) throw new Error('UNSUPPORTED_IMAGE_FORMAT_PNG_OR_JPEG_REQUIRED')

  let colorStats = null
  try {
    const cMod = await import('@napi-rs/canvas')
    if (cMod?.loadImage && cMod?.createCanvas) {
      const img = await cMod.loadImage(bytes)
      const w = Math.min(64, img.width || meta.width || 64)
      const h = Math.min(64, img.height || meta.height || 64)
      const surf = cMod.createCanvas(w, h)
      const ctx = surf.getContext('2d')
      ctx.drawImage(img, 0, 0, w, h)
      const data = ctx.getImageData(0, 0, w, h).data
      let r = 0, g = 0, b = 0, dark = 0, bright = 0, n = 0
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 16) continue
        r += data[i]; g += data[i + 1]; b += data[i + 2]; n++
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
        if (lum < 70) dark++
        if (lum > 210) bright++
      }
      if (n > 0) {
        const avgR = Math.round(r / n), avgG = Math.round(g / n), avgB = Math.round(b / n)
        const hex = '#' + [avgR, avgG, avgB].map(v => v.toString(16).padStart(2, '0')).join('')
        colorStats = {
          mean_rgb: [avgR, avgG, avgB],
          mean_hex: hex,
          dark_pixel_ratio: +(dark / n).toFixed(3),
          bright_pixel_ratio: +(bright / n).toFixed(3),
          likely_line_sketch: bright / n > 0.7 && dark / n > 0.01 && dark / n < 0.25
        }
      }
    }
  } catch {
    colorStats = null
  }

  return {
    sha256: sha256(bytes),
    bytes: bytes.length,
    mime: meta.mime,
    width_px: meta.width,
    height_px: meta.height,
    aspect_ratio: meta.width && meta.height ? +(meta.width / meta.height).toFixed(4) : null,
    color_stats: colorStats
  }
}

export async function ingestMultimodalCreativeInput({
  projectAssetsDir, natural_language='', images=[], visual_observations=[],
  sketch_notes=[], requirements={}, existing_intent=null
}) {
  const ts=nowIso()
  await mkdir(projectAssetsDir,{recursive:true})
  const storedImages=[]
  for (const item of images) {
    const filePath=typeof item==='string'?item:item?.path
    if (!filePath) throw Error('IMAGE_PATH_REQUIRED')
    const bytes=await readFile(filePath)
    const info=await inspectImageLocally(filePath, bytes)
    const stored_name='ref-'+info.sha256+(info.mime==='image/png'?'.png':'.jpg')
    const dest=join(projectAssetsDir,stored_name)
    try { await writeFile(dest,bytes,{flag:'wx'}) }
    catch(e) { if(e.code!=='EEXIST'||sha256(await readFile(dest))!==info.sha256) throw e }
    storedImages.push({...info,stored_name,original_name:basename(filePath),modality:item.modality??'image'})
  }
  const observations=visual_observations.map(obs=>{
    const id=obs.image_sha256 ?? (storedImages.length===1?storedImages[0].sha256:null)
    const knownImages=[...(existing_intent?.media_attachments??[]),...storedImages]
    if ((id!=null && (!/^[a-f0-9]{64}$/.test(id) || !knownImages.some(x=>x.sha256===id))) ||
        (!id && storedImages.length)) throw Error('OBSERVATION_IMAGE_REQUIRED')
    if (!obs.field || obs.value===undefined || (!id&&!obs.source)) throw Error('OBSERVATION_SOURCE_REQUIRED')
    return {...obs,source:id?'host:'+id:obs.source}
  })
  const intent=buildProductIntent({natural_language,visual_observations:observations,sketch_notes,requirements,existing_intent})
  intent.media_attachments=[...(existing_intent?.media_attachments??[]), ...storedImages.map(m=>({...m,recorded_at:ts}))]
  const conflicts=observations.flatMap(o=>{
    const field=intent.fields[o.field]
    return ['USER_STATED','USER_CONFIRMED'].includes(field?.status) && JSON.stringify(o.value)!==JSON.stringify(field.value)
      ? [{field:o.field,user_stated:field.value,visually_observed:o.value}] : []
  })
  return {intent, attachments:storedImages, conflicts, vision_status:observations.length?'HOST_OBSERVATIONS_SUPPLIED':
    storedImages.length?'HOST_OBSERVATIONS_REQUIRED':'NO_IMAGE_PROVIDED',
    warnings:storedImages.length&&!observations.length?['Local image inspection provides metadata only. Request host observations or a description.']:[]}
}
