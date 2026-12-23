import {createRequire} from 'node:module'
import {existsSync} from 'node:fs'
const require=createRequire(import.meta.url)
export const packed=existsSync(new URL('../offline/package.json',import.meta.url))
export const lib=require(packed?'../offline/pdf.cjs':'pdf-lib')
export const fontkit=require(packed?'../offline/font.cjs':'@pdf-lib/fontkit')
export const fonts=packed?require('../offline/fonts.json'):null
export const canvas=()=>require(packed?'../offline/canvas/index.js':'@napi-rs/canvas')
export const reader=async()=>({
  ...await (packed?import('../offline/pdf.min.mjs'):import('pdfjs-dist/legacy/build/pdf.mjs')),
  createCanvas:canvas().createCanvas
})
