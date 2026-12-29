// Pratinjau kamera langsung (WebRTC) dan kiriman take ke Studio lewat data channel.
// Sinyal lewat ruangan yang sama (Firebase).
const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
const clean = o => JSON.parse(JSON.stringify(o));
// Kandidat ICE bisa datang sebelum offer/answer selesai dipasang. Tanpa antrean,
// kandidat itu ditolak diam-diam dan sambungan kadang gagal (layar hitam).
function iceQ(pc) {
  const q = [];
  pc._ice = {
    add(c) { if (pc.remoteDescription && pc.remoteDescription.type) pc.addIceCandidate(c).catch(() => {}); else q.push(c); },
    flush() { q.splice(0).forEach(c => pc.addIceCandidate(c).catch(() => {})); }
  };
  return pc;
}
const CHUNK = 64 * 1024;

// Dijalankan di HP berperan Kamera.
export function startCameraShare(room) {
  if (!window.RTCPeerConnection) return () => {};
  const peers = {};
  const pending = new Map();
  room.takeChannels = {};
  const ch = 'rtc-' + room.id;
  room.sync.clear(ch);
  const close = sid => {
    const pc = peers[sid];
    if (pc) { try { pc.close(); } catch {} delete peers[sid]; }
    if (room.takeChannels[sid]) { delete room.takeChannels[sid]; room.emit('takechan'); }
  };
  // Selama merekam, pratinjau diturunkan supaya HP Kamera tidak panas dan rekaman tidak kehilangan frame.
  let heavy = false;
  const MAX_VIEWERS = 4;
  const kind = {};
  const tune = (sender, small) => {
    try {
      const p = sender.getParameters();
      p.encodings = p.encodings && p.encodings.length ? p.encodings : [{}];
      const e = p.encodings[0];
      e.maxBitrate = small ? (heavy ? 300000 : 700000) : (heavy ? 1200000 : 2500000);
      e.scaleResolutionDownBy = small ? (heavy ? 4 : 3) : (heavy ? 2 : 1.5);
      e.maxFramerate = heavy ? (small ? 12 : 20) : 30;
      sender.setParameters(p).catch(() => {});
    } catch {}
  };
  const retune = () => Object.entries(peers).forEach(([sid, pc]) => pc.getSenders().forEach(s => { if (s.track && s.track.kind === 'video') tune(s, kind[sid]); }));
  room.rtcLoad = on => { if (heavy === !!on) return; heavy = !!on; retune(); };
  async function connect(sid, opt = {}) {
    close(sid);
    const stream = room.camStream;
    if (!stream) { pending.set(sid, opt); return; }
    pending.delete(sid);
    if (Object.keys(peers).length >= MAX_VIEWERS) return;
    kind[sid] = !!opt.preview;
    const pc = iceQ(new RTCPeerConnection({ iceServers: ICE }));
    peers[sid] = pc;
    const vt = stream.getVideoTracks()[0];
    if (vt) tune(pc.addTrack(vt, stream), opt.preview);
    // Pratinjau saja (mis. Prompter): tanpa jalur take, bitrate lebih rendah.
    const dc = opt.preview ? null : pc.createDataChannel('takes', { ordered: true });
    if (dc) dc.binaryType = 'arraybuffer';
    if (dc) dc.onopen = () => { room.takeChannels[sid] = dc; room.emit('takechan'); };
    if (dc) dc.onclose = () => { if (room.takeChannels[sid] === dc) { delete room.takeChannels[sid]; room.emit('takechan'); } };
    pc.onicecandidate = e => { if (e.candidate) room.sync.send('rtc-' + sid, { type: 'ice', from: room.id, cand: clean(e.candidate.toJSON()) }); };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) close(sid); };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    room.sync.send('rtc-' + sid, { type: 'offer', from: room.id, sdp: offer.sdp });
  }
  room.sync.listen(ch, m => {
    if (!m || !m.from) return;
    if (m.type === 'want') connect(m.from, { preview: !!m.preview }).catch(() => {});
    else if (m.type === 'answer' && peers[m.from]) { const pc = peers[m.from]; pc.setRemoteDescription({ type: 'answer', sdp: m.sdp }).then(() => pc._ice.flush()).catch(() => {}); }
    else if (m.type === 'ice' && peers[m.from]) peers[m.from]._ice.add(m.cand);
    else if (m.type === 'bye') close(m.from);
  });
  const unsub = room.sub('camstream', () => {
    const stream = room.camStream;
    if (!stream) return;
    [...pending].forEach(([sid, opt]) => connect(sid, opt).catch(() => {}));
    const vt = stream.getVideoTracks()[0];
    Object.values(peers).forEach(pc => pc.getSenders().forEach(s => { if (s.track && s.track.kind === 'video' && vt) s.replaceTrack(vt).catch(() => {}); }));
  });
  return () => { unsub(); Object.keys(peers).forEach(close); };
}

// Kirim satu take lewat data channel. Selesai saat Studio membalas "ok".
// paused(): selama true (mis. kamera sedang merekam), kiriman ditahan supaya rekaman tidak terganggu.
export async function sendTake(dc, t, meta, onProg, paused = () => false) {
  const size = t.blob.size;
  dc.bufferedAmountLowThreshold = 1 << 20;
  let okSeen = false, okRes = null, to = null;
  const h = e => { if (typeof e.data !== 'string') return; try { const m = JSON.parse(e.data); if (m.type === 'ok' && m.id === t.id) { okSeen = true; if (okRes) okRes(); } } catch {} };
  dc.addEventListener('message', h);
  dc.send(JSON.stringify({ type: 'take', id: t.id, size, ...meta }));
  let off = 0;
  try {
  while (off < size) {
    if (dc.readyState !== 'open') throw new Error('closed');
    while (paused()) { await new Promise(r => setTimeout(r, 500)); if (dc.readyState !== 'open') throw new Error('closed'); }
    if (dc.bufferedAmount > (8 << 20)) await new Promise(r => dc.addEventListener('bufferedamountlow', r, { once: true }));
    const ab = await t.blob.slice(off, off + CHUNK).arrayBuffer();
    if (!ab.byteLength) throw new Error('read');
    dc.send(ab);
    off += ab.byteLength;
    onProg && onProg(off / size);
  }
  dc.send(JSON.stringify({ type: 'end', id: t.id }));
  // Batas tunggu dihitung setelah berkas terkirim penuh; Mac butuh waktu merapikan berkas besar.
  await new Promise((res, rej) => {
    if (okSeen) return res();
    okRes = res;
    to = setTimeout(() => rej(new Error('timeout')), 120000 + Math.min(600000, size / 1e5));
  });
  } catch (err) {
    try { if (dc.readyState === 'open') dc.send(JSON.stringify({ type: 'abort', id: t.id })); } catch {}
    throw err;
  } finally { clearTimeout(to); dc.removeEventListener('message', h); }
}

// Dijalankan di Studio: pratinjau dari kamera dan penerima take.
export function createViewer(room, { onTake, onProgress, preview = false } = {}) {
  const pcs = {};
  const ch = 'rtc-' + room.id;
  room.sync.clear(ch);
  room.sync.listen(ch, async m => {
    if (!m || !m.from) return;
    const pc = pcs[m.from];
    if (m.type === 'offer' && pc) {
      try { await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp }); } catch { return; }
      pc._ice.flush();
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      room.sync.send('rtc-' + m.from, { type: 'answer', from: room.id, sdp: ans.sdp });
    } else if (m.type === 'ice' && pc) pc._ice.add(m.cand);
  });
  const receive = (camId, dc) => {
    dc.binaryType = 'arraybuffer';
    let cur = null;
    dc.onclose = () => { if (cur && onProgress) onProgress(camId, cur.meta, null); cur = null; };
    dc.onmessage = async e => {
      if (typeof e.data === 'string') {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m.type === 'take') { if (cur && onProgress) onProgress(camId, cur.meta, null); cur = { meta: m, parts: [], got: 0 }; onProgress && onProgress(camId, m, 0); }
        else if (m.type === 'abort' && cur && cur.meta.id === m.id) { const meta = cur.meta; cur = null; onProgress && onProgress(camId, meta, null); }
        else if (m.type === 'end' && cur && cur.meta.id === m.id) {
          const meta = cur.meta, blob = new Blob(cur.parts, { type: meta.mime || 'video/mp4' });
          cur = null;
          try { if (onTake) await onTake(camId, meta, blob); dc.send(JSON.stringify({ type: 'ok', id: meta.id })); } catch {}
          onProgress && onProgress(camId, meta, null);
        }
        return;
      }
      if (!cur) return;
      cur.parts.push(e.data); cur.got += e.data.byteLength;
      onProgress && onProgress(camId, cur.meta, cur.got / (cur.meta.size || 1));
    };
  };
  return {
    watch(camId, onStream, onState) {
      this.stop(camId);
      const pc = iceQ(new RTCPeerConnection({ iceServers: ICE }));
      pcs[camId] = pc;
      pc.addTransceiver('video', { direction: 'recvonly' });
      pc.ontrack = e => onStream(e.streams[0] || new MediaStream([e.track]));
      pc.ondatachannel = e => { if (e.channel.label === 'takes') receive(camId, e.channel); };
      pc.onicecandidate = e => { if (e.candidate) room.sync.send('rtc-' + camId, { type: 'ice', from: room.id, cand: clean(e.candidate.toJSON()) }); };
      pc.onconnectionstatechange = () => onState && onState(pc.connectionState);
      room.sync.send('rtc-' + camId, preview ? { type: 'want', from: room.id, preview: true } : { type: 'want', from: room.id });
    },
    stop(camId) {
      const pc = pcs[camId];
      if (pc) { try { pc.close(); } catch {} delete pcs[camId]; room.sync.send('rtc-' + camId, { type: 'bye', from: room.id }); }
    },
    stopAll() { Object.keys(pcs).forEach(id => this.stop(id)); }
  };
}
