const { readFile, writeFile, rm } = require('node:fs/promises');
const { resolve, join } = require('node:path');
const { createHash } = require('node:crypto');
const { parseArgs } = require('node:util');
const { benchmarkDate } = require('./lib/benchmark-data.cjs');
const { validateDate } = require('./capture-dashboard.cjs');

function buildTeamsMessage(manifest, images, today = benchmarkDate()) {
  validateDate(manifest.date);
  if (manifest.schemaVersion !== 1 || manifest.images?.length !== 2 || images.length !== 2) throw new Error('Two captured images are required.');
  const names = ['Inventory', 'Receiving'];
  const hostedContents = images.map((png, index) => {
    const image = manifest.images[index];
    if (image.name !== names[index] || !Buffer.isBuffer(png) || png.length < 24 ||
        !png.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
        image.width !== png.readUInt32BE(16) || image.height !== png.readUInt32BE(20) ||
        image.sha256 !== createHash('sha256').update(png).digest('hex')) {
      throw new Error('Screenshot validation failed. Capture both views again.');
    }
    return { '@microsoft.graph.temporaryId': String(index + 1), contentType: 'image/png', contentBytes: png.toString('base64') };
  });
  const heading = manifest.date === today ? `Here are today's Benchmarks (${manifest.date}, GMT-4):` : `Benchmarks for ${manifest.date} (GMT-4):`;
  const content = `<p>${heading}</p><p>Latest available measurements for this date; empty reruns retain earlier values.</p>` +
    names.map((name, index) => `<p><strong>${name}:</strong></p><p><img src="../hostedContents/${index + 1}/$value" alt="${name} benchmarks" width="720" height="${Math.round(manifest.images[index].height / 2)}"></p>`).join('');
  const message = { body: { contentType: 'html', content }, hostedContents };
  if (Buffer.byteLength(JSON.stringify(message)) > 4_000_000) throw new Error('Screenshot message exceeds the conservative 4 MB request limit.');
  return message;
}

async function prepareMessage(date) {
  validateDate(date);
  const directory = resolve(__dirname, '../benchmark-results/teams', date);
  const destination = join(directory, 'message.json');
  await rm(destination, { force: true });
  const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'));
  if (manifest.date !== date || manifest.images?.length !== 2) throw new Error('Capture manifest does not match the requested date.');
  const expected = [`inventory-${date}.png`, `receiving-${date}.png`];
  if (manifest.images.some((image, index) => image.filename !== expected[index])) throw new Error('Unexpected screenshot filenames.');
  const images = await Promise.all(expected.map(filename => readFile(join(directory, filename))));
  const message = buildTeamsMessage(manifest, images);
  await writeFile(destination, JSON.stringify(message));
  return destination;
}

if (require.main === module) {
  const { values } = parseArgs({ options: { date: { type: 'string', default: benchmarkDate() } } });
  prepareMessage(values.date).then(destination => console.log(`Private Teams message prepared: ${destination}. Nothing sent.`))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { buildTeamsMessage, prepareMessage };