"""Build a deterministic PNG for tauri icon; no extra packages."""
import struct,zlib
def chunk(name,data):
    return struct.pack(">I",len(data))+name+data+struct.pack(">I",zlib.crc32(name+data))
n=512
rows=[]
for y in range(n):
    row=bytearray([0])
    for x in range(n):
        c=(25,45,39,255)
        if (x-213)**2+(y-218)**2<122**2: c=(192,81,65,255)
        if 280<x<340 and 250<y<410 and abs(x-y+35)<45: c=(207,161,103,255)
        if (x-376)**2+(y-139)**2<40**2: c=(244,233,206,255)
        row.extend(c)
    rows.append(row)
open("icon.png","wb").write(b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",n,n,8,6,0,0,0))+chunk(b"IDAT",zlib.compress(b"".join(rows)))+chunk(b"IEND",b""))
