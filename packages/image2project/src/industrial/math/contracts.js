// Pure contract helpers. Never coerce unknown measurements.

function finite(v,label,min=0,max=1000000){if(typeof v!=="number"||!Number.isFinite(v)||v<min||v>max)throw Error(label+": out of numeric domain");return v}

function exact(obj,keys,label){if(!obj||typeof obj!=="object"||Array.isArray(obj)||Object.keys(obj).sort().join("|")!==[...keys].sort().join("|"))throw Error(label+": fields must match contract");return obj}

function identifier(v,label){if(typeof v!=="string"||!/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,79}$/.test(v)||/[. ]$/.test(v))throw Error(label+": invalid identifier");return v}

function positive(v,label){return finite(v,label,0.000001,100000)}

export {finite,exact,identifier,positive};
