// Input is in the calibrated blade frame. Flip pitch and twist together via
// M R M, with M reflecting Y. This preserves yaw and handedness, and unlike
// Euler extraction stays continuous when the blade is flat.
export function firstPersonBladeRotation(matrix) {
 if(!Array.isArray(matrix)||matrix.length!==3||matrix.some(row=>!Array.isArray(row)||row.length!==3||row.some(v=>!Number.isFinite(v))))return null;
 const [a,b,c]=matrix[0],[d,e,f]=matrix[1],[g,h,i]=matrix[2];
 return [[a,-b,c],[-d,e,-f],[g,-h,i]];
}
