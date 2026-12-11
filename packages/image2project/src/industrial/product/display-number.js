// Presentation only. Never use this formatter for stored engineering values or geometry.
export const MAX_DECIMAL_PLACES=8;
export function formatEngineeringNumber(value,places=MAX_DECIMAL_PLACES){
 if(typeof value!=='number'||!Number.isFinite(value))throw Error('finite display value required');
 if(!Number.isInteger(places)||places<0||places>MAX_DECIMAL_PLACES)throw Error('display precision must be 0..8 decimal places');
 if(value===0)return '0';
 const trim=s=>s.includes('.')?s.replace(/0+$/,'').replace(/\.$/,''):s;
 const fixed=value.toFixed(places);
 if(Math.abs(value)>=1e21||Number(fixed)===0){
  const [mantissa,exponent]=value.toExponential(places).split('e');
  return trim(mantissa)+'e'+String(Number(exponent));
 }
 return trim(fixed);
}
