// The sensor's rotation is already in the calibrated, upright blade frame.
// Reverse just forward/backward tilt after translation and swing are computed.
// Keep the blade's horizontal heading and its in-plane twist.
export function firstPersonBladeRotation(matrix) {
 if(!Array.isArray(matrix)||matrix.length!==3||matrix.some(row=>!Array.isArray(row)||row.length!==3||row.some(v=>!Number.isFinite(v))))return null;
 const [nx,ny,nz]=matrix.map(row=>row[2]);
 const flat=Math.hypot(nx,nz);
 if(Math.abs(ny)<1e-9)return matrix;
 const pitch=Math.atan2(-ny,flat);
// Lateral axis is perpendicular to the blade's projected heading. At vertical
// heading is undefined; keep the local blade edge as the fallback axis.
 const [lx,lz]=[matrix[0][0],matrix[2][0]];
 const edge=Math.hypot(lx,lz);
 const [kx,kz]=flat>1e-9?[nz/flat,-nx/flat]:edge>1e-9?[lx/edge,lz/edge]:[1,0];
 const c=Math.cos(-2*pitch),s=Math.sin(-2*pitch),t=1-c;
 const correction=[[c+kx*kx*t,-kz*s,kx*kz*t],[kz*s,c,-kx*s],[kx*kz*t,kx*s,c+kz*kz*t]];
 return correction.map(row=>[0,1,2].map(col=>row.reduce((sum,v,i)=>sum+v*matrix[i][col],0)));
}
