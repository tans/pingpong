// Estella 3D uses world pixels for shapes and velocities; use 100 px/m.
export const PPU=100;
export const court=Object.freeze({width:152.5,length:274,top:0,thickness:2.5,netHeight:15.25,
 netThickness:.8,netOverhang:15.25,floor:-76,ballRadius:2,ballMass:.0027});
export const surfaces=Object.freeze([
 {name:'Table',position:[0,-court.thickness/2,0],size:[court.width,court.thickness,court.length],restitution:Math.sqrt(23/30),friction:.18},
 {name:'Net',position:[0,court.netHeight/2,0],size:[court.width+2*court.netOverhang,court.netHeight,court.netThickness],restitution:.16,friction:.18},
 {name:'Floor',position:[0,court.floor-3,0],size:[700,6,700],restitution:.4,friction:.26},
]);
export const probes=Object.freeze([
 {name:'Table drop',position:[0,32,45],expect:'Table'}, // centre 2 px + 30 cm gap
 {name:'Floor drop',position:[102,-44,45],expect:'Floor'},
]);
export const vector=([x,y,z])=>({x,y,z});
