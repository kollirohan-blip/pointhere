// Peer-to-peer call between the helper's laptop (host) and the relative's phone (joiner).
// Uses the PeerJS global loaded from vendor/peerjs.min.js. Data channel messages are JSON (protocol.js).
import { isValid } from './protocol.js';

export const STUN = [{ urls: 'stun:stun.l.google.com:19302' }];

function emitter() {
  const handlers = {};
  return {
    on(evt, cb) { (handlers[evt] ||= []).push(cb); return this; },
    emit(evt, ...args) { for (const cb of handlers[evt] || []) { try { cb(...args); } catch (e) { console.error(e); } } },
  };
}

function peerConfig(iceServers, peerOpts) {
  return { debug: 1, ...(peerOpts || {}), config: { iceServers: [...STUN, ...(iceServers || [])] } };
}

/** Reports the media connection's health: 'connected', 'disconnected' (may recover), 'failed', 'closed'. */
function watchLink(call, ev) {
  const pc = call.peerConnection;
  if (!pc || pc.__phWatched) return;
  pc.__phWatched = true;
  const report = () => ev.emit('link', pc.connectionState || pc.iceConnectionState);
  if ('connectionState' in pc) pc.addEventListener('connectionstatechange', report);
  else pc.addEventListener('iceconnectionstatechange', report);
}

function wireData(conn, ev, state) {
  conn.on('open', () => { state.conn = conn; ev.emit('connected'); });
  conn.on('data', (m) => { if (isValid(m)) ev.emit('message', m); });
  conn.on('close', () => { if (state.conn === conn && !conn.__replaced) { state.conn = null; ev.emit('closed', 'data'); } });
  conn.on('error', (e) => ev.emit('error', { type: 'data', message: String(e && e.message || e) }));
}

/** The helper's side. Waits for the relative to connect and call in with their camera. */
export function hostSession({ id, iceServers, peerOpts, Peer = globalThis.Peer }) {
  const ev = emitter();
  const state = { conn: null, call: null, mic: null, closed: false };
  const peer = new Peer(id, peerConfig(iceServers, peerOpts));
  peer.on('open', (pid) => ev.emit('open', pid));
  peer.on('connection', (conn) => {
    // The phone reloaded and joined again: retire the old link without reporting it as a hang-up.
    if (state.conn && state.conn !== conn) { state.conn.__replaced = true; state.conn.close(); }
    wireData(conn, ev, state);
  });
  const answerCall = (call) => {
    call.answer(state.mic || undefined);
    watchLink(call, ev);
    call.on('stream', (remote) => { watchLink(call, ev); ev.emit('call', remote); });
    call.on('close', () => { if (state.call === call && !call.__replaced) { state.call = null; ev.emit('closed', 'call'); } });
  };
  peer.on('call', (call) => {
    if (state.call && state.call !== call) { state.call.__replaced = true; state.call.close(); }
    state.call = call;
    answerCall(call);
  });
  peer.on('error', (e) => ev.emit('error', { type: e.type || 'peer', message: String(e.message || e) }));
  peer.on('disconnected', () => { if (!state.closed) { try { peer.reconnect(); } catch { /* signaling only */ } } });
  return Object.assign(ev, {
    peer,
    send(msg) { if (state.conn && state.conn.open) { state.conn.send(msg); return true; } return false; },
    answer(micStream) { state.mic = micStream; },
    get connected() { return !!(state.conn && state.conn.open); },
    close() { state.closed = true; try { state.conn && state.conn.close(); state.call && state.call.close(); } finally { peer.destroy(); } },
  });
}

/** The relative's side. Connects to the helper and sends the camera; gets the helper's voice back. */
export function joinSession({ id, iceServers, peerOpts, stream, Peer = globalThis.Peer }) {
  const ev = emitter();
  const state = { conn: null, call: null, closed: false };
  const peer = new Peer(undefined, peerConfig(iceServers, peerOpts));
  peer.on('open', (pid) => {
    ev.emit('open', pid);
    wireData(peer.connect(id, { reliable: true, serialization: 'json' }), ev, state);
    const call = peer.call(id, stream);
    state.call = call;
    watchLink(call, ev); // now, not on 'stream': a helper with no mic sends no stream back
    call.on('stream', (remote) => { watchLink(call, ev); ev.emit('call', remote); });
    call.on('close', () => { if (state.call === call) { state.call = null; ev.emit('closed', 'call'); } });
  });
  peer.on('error', (e) => ev.emit('error', { type: e.type || 'peer', message: String(e.message || e) }));
  peer.on('disconnected', () => { if (!state.closed) { try { peer.reconnect(); } catch { /* signaling only */ } } });
  return Object.assign(ev, {
    peer,
    send(msg) { if (state.conn && state.conn.open) { state.conn.send(msg); return true; } return false; },
    answer() {},
    get connected() { return !!(state.conn && state.conn.open); },
    close() { state.closed = true; try { state.conn && state.conn.close(); state.call && state.call.close(); } finally { peer.destroy(); } },
  });
}
