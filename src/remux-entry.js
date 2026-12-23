// Ubah hasil MediaRecorder (MP4 terpecah / WebM tanpa durasi) jadi berkas biasa
// yang bisa dibuka Foto, QuickTime, dan Finder, tanpa encode ulang.
// Memakai Mediabunny (MPL-2.0, https://mediabunny.dev), dimuat hanya saat dibutuhkan.
import { Input, Output, Conversion, BlobSource, BufferTarget, MP4, QTFF, WEBM, MATROSKA, Mp4OutputFormat, WebMOutputFormat } from 'mediabunny';

async function remux(blob, type = '') {
  const input = new Input({ source: new BlobSource(blob), formats: [MP4, QTFF, WEBM, MATROSKA] });
  const fmt = await input.getFormat();
  const isWebm = /webm|matroska/i.test(fmt.name || '') || /webm/.test(type);
  const output = new Output({ format: isWebm ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const conv = await Conversion.init({ input, output });
  if (!conv.isValid) throw new Error('remux-invalid');
  await conv.execute();
  const outType = isWebm ? 'video/webm' : 'video/mp4';
  return { blob: new Blob([output.target.buffer], { type: outType }), type: outType };
}
window.PrompterRemux = { remux };
