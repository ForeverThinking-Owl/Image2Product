// Numeric domain checks. No IO.
function mm(value,name,min=0,max=100000){
  if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max) throw Error(name+': expected finite mm in ['+min+','+max+']');
  return value;
}

function count(value,name,min=0,max=50){
  if(!Number.isInteger(value)||value<min||value>max)throw Error(name+': invalid count');
  return value;
}
export {mm,count};
