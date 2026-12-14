// The handle is prebaked in screen coordinates, but mesh offsets are in
// Estella's y-up world coordinates. This is a display anchor, not a collider.
export const translateHandleAnchor=(handle,shift)=>({x:handle.x+shift.x,y:handle.y-shift.y});
