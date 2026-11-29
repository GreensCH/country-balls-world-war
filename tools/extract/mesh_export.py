"""Export province/ball meshes from the Unity build (VertexData + IndexBuffer)."""
import json, struct, sys
import UnityPy

BUILD = 'game/Build/81538ec33d7f7011d64f5e305888f7a9.data'
OUT = 'assets/extracted/meshes.json'
FMT = {0: ('f', 4), 1: ('e', 2), 2: ('B', 1), 3: ('b', 1), 4: ('H', 2), 5: ('h', 2), 6: ('B', 1), 7: ('b', 1), 8: ('H', 2), 9: ('h', 2), 10: ('I', 4), 11: ('i', 4)}

env = UnityPy.load(BUILD)
out = []
for o in env.objects:
    if o.type.name != 'Mesh':
        continue
    m = o.read(check_read=False)
    vd = m.m_VertexData
    ch = vd.m_Channels
    data = bytes(vd.m_DataSize)
    n = vd.m_VertexCount
    off = 0
    layout = {}
    for i, c in enumerate(ch):
        if c.dimension == 0:
            continue
        f, size = FMT[c.format]
        layout[i] = (off, f, size, c.dimension)
        off += size * c.dimension
    stride = off
    pos = layout.get(0)
    idx_fmt = '<H' if getattr(m, 'm_IndexFormat', 0) == 0 else '<I'
    idx_size = 2 if idx_fmt == '<H' else 4
    idx = list(struct.unpack_from('<' + ('H' if idx_size == 2 else 'I') * (len(m.m_IndexBuffer) // idx_size), bytes(m.m_IndexBuffer), 0)) if m.m_IndexBuffer else []
    entry = {'pathId': o.path_id, 'verts': n, 'stride': stride, 'indices': len(idx), 'submeshes': len(m.m_SubMeshes or [])}
    if pos and n:
        poff, pf, psize, pdim = pos
        pts = [struct.unpack_from('<' + pf * pdim, data, v * stride + poff) for v in range(n)]
        entry['bbox'] = [round(min(p[0] for p in pts), 3), round(min(p[1] for p in pts), 3), round(max(p[0] for p in pts), 3), round(max(p[1] for p in pts), 3)]
        if n <= 20000:
            entry['positions'] = [[round(p[0], 5), round(p[1], 5)] for p in pts]
            entry['triangles'] = idx
    out.append(entry)

out.sort(key=lambda e: -e['verts'])
json.dump(out, open(OUT, 'w'))
print(f'meshes={len(out)} -> {OUT}')
for e in out[:8]:
    print(f"  id={e['pathId']:<6} verts={e['verts']:<6} tris={e['indices']//3:<6} bbox={e.get('bbox')}")
