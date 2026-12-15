// Reassembles public/models/tinyvoca/model.onnx from its committed .part files.
// The ~21 MB ONNX model is stored split because single-file pushes over slow
// connections fail; `npm install` (postinstall) and `npm run build` (prebuild)
// restore the real file.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(process.cwd(), 'public', 'models', 'tinyvoca');
const target = join(dir, 'model.onnx');

const parts = readdirSync(dir)
  .filter((name) => /^model\.onnx\.part\d+$/.test(name))
  .sort(
    (a, b) =>
      Number(a.slice('model.onnx.part'.length)) - Number(b.slice('model.onnx.part'.length)),
  );

if (parts.length === 0) {
  console.warn('[assemble-model] no model.onnx.part* files found; skipping');
  process.exit(0);
}

const assembled = Buffer.concat(parts.map((name) => readFileSync(join(dir, name))));

if (existsSync(target) && readFileSync(target).equals(assembled)) {
  console.log(`[assemble-model] ${target} already assembled (${assembled.length} bytes)`);
  process.exit(0);
}

writeFileSync(target, assembled);
console.log(
  `[assemble-model] wrote ${target} (${assembled.length} bytes from ${parts.length} parts)`,
);
