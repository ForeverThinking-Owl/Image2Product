import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
export const lib=require('pdf-lib')
export const fontkit=require('@pdf-lib/fontkit')
export const fonts=null
export const canvas=()=>require('@napi-rs/canvas')
export const reader=async()=>({
  ...await import('pdfjs-dist/legacy/build/pdf.mjs'),
  createCanvas:canvas().createCanvas
})
