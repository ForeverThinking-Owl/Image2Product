// Separate output from the marketplace evidence and preserve the same core hash.
import {build} from './markets.mjs'
if(!process.argv[2])throw Error('EXTERNAL_OUTPUT_DIRECTORY_REQUIRED')
console.log(JSON.stringify(build({portable:true}).packages))
