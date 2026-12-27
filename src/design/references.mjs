// Local file metadata and host-supplied image observations.
import { createHash } from 'node:crypto'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { buildProductIntent, nowIso } from './intent.mjs'

const PNG_SIG = '89504e470d0a1a0a'
const JPEG_SIG = 'ffd8ff'
const MAX_IMAGE_BYTES = 24 * 1024 * 1024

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

// Read the header and bind the original bytes to observations made by the host.
export async function inspectImageLocally(imagePath, bytes = null) {
  bytes ??= await readFile(imagePath)
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) {
    throw new Error('INVALID_IMAGE_SIZE')
  }
  const png = parsePngDimensions(bytes)
  const jpeg = png ? null : parseJpegDimensions(bytes)
  const meta = png ?? jpeg
  if (!meta) throw new Error('UNSUPPORTED_IMAGE_FORMAT_PNG_OR_JPEG_REQUIRED')

  return {
    sha256: sha256(bytes),
    bytes: bytes.length,
    mime: meta.mime,
    width_px: meta.width,
    height_px: meta.height,
    aspect_ratio: meta.width && meta.height ? +(meta.width / meta.height).toFixed(4) : null,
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
    if ((await stat(filePath)).size>MAX_IMAGE_BYTES) throw Error('INVALID_IMAGE_SIZE')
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
    return {...obs,image_sha256:id,source:id?'host:'+id:obs.source}
  })
  let intent=buildProductIntent({natural_language,visual_observations:observations,sketch_notes,requirements,existing_intent})
  const media=new Map((existing_intent?.media_attachments??[]).map(m=>[m.sha256,m]))
  for(const m of storedImages) if(!media.has(m.sha256))media.set(m.sha256,{...m,recorded_at:ts})
  intent.media_attachments=[...media.values()]
  // An identical retry with a fresh request ID must not age out valid views.
  if (existing_intent && !natural_language && !sketch_notes.length && !Object.keys(requirements).length &&
      intent.observations.length===existing_intent.observations?.length &&
      media.size===(existing_intent.media_attachments??[]).length) intent=existing_intent
  const conflicts=observations.flatMap(o=>{
    const field=intent.fields[o.field]
    return ['USER_STATED','USER_CONFIRMED'].includes(field?.status) && JSON.stringify(o.value)!==JSON.stringify(field.value)
      ? [{field:o.field,user_stated:field.value,visually_observed:o.value}] : []
  })
  return {intent, attachments:storedImages, conflicts, vision_status:observations.length?'HOST_OBSERVATIONS_SUPPLIED':
    storedImages.length?'HOST_OBSERVATIONS_REQUIRED':'NO_IMAGE_PROVIDED',
    warnings:storedImages.length&&!observations.length?['Local image inspection provides metadata only. Request host observations or a description.']:[]}
}
