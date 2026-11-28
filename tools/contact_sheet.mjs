/*
 * Compose a contact sheet from a frame directory.
 *
 *   node tools/contact_sheet.mjs <framesDir> <out.png> [names...]
 *
 * Frames are downscaled 2x (nearest neighbour, keeps pixel edges sharp) and
 * tiled 3 per row.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { PNG } from "pngjs";

export function contactSheet(dir, outFile, names, { scale = 2, columns = 3 } = {}) {
  const tiles = [];
  for (const name of names) {
    const file = `${dir}/${name}${name.endsWith(".png") ? "" : ".png"}`;
    if (!existsSync(file)) continue;
    const img = PNG.sync.read(readFileSync(file));
    const tw = Math.floor(img.width / scale);
    const th = Math.floor(img.height / scale);
    const tile = new PNG({ width: tw, height: th });
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        const si = ((y * scale) * img.width + x * scale) * 4;
        const di = (y * tw + x) * 4;
        tile.data[di] = img.data[si];
        tile.data[di + 1] = img.data[si + 1];
        tile.data[di + 2] = img.data[si + 2];
        tile.data[di + 3] = 255;
      }
    }
    tiles.push(tile);
  }
  if (!tiles.length) throw new Error(`no frames found in ${dir}`);

  const tw = tiles[0].width;
  const th = tiles[0].height;
  const rows = Math.ceil(tiles.length / columns);
  const gutter = 6;
  const sheet = new PNG({
    width: columns * tw + (columns + 1) * gutter,
    height: rows * th + (rows + 1) * gutter,
  });
  // background
  for (let i = 0; i < sheet.data.length; i += 4) {
    sheet.data[i] = 24;
    sheet.data[i + 1] = 24;
    sheet.data[i + 2] = 24;
    sheet.data[i + 3] = 255;
  }
  tiles.forEach((tile, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const ox = gutter + col * (tw + gutter);
    const oy = gutter + row * (th + gutter);
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        const si = (y * tw + x) * 4;
        const di = ((oy + y) * sheet.width + ox + x) * 4;
        sheet.data[di] = tile.data[si];
        sheet.data[di + 1] = tile.data[si + 1];
        sheet.data[di + 2] = tile.data[si + 2];
        sheet.data[di + 3] = 255;
      }
    }
  });
  writeFileSync(outFile, PNG.sync.write(sheet));
  return outFile;
}

const isMain = process.argv[1] && process.argv[1].endsWith("contact_sheet.mjs");
if (isMain) {
  const [, , dir, out, ...names] = process.argv;
  const list = names.length ? names : ["00_menu", "02_select_china", "03_game_start", "05_attack_launch", "07_play_28s", "09_play_88s"];
  console.log(contactSheet(dir, out, list));
}
