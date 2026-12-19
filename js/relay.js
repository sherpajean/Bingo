// Relais public MQTT par WebSocket sécurisé : passe par n'importe quel réseau, comme un site web.
// Animateur : écoute <salle>/up et écrit à chaque joueur sur <salle>/p/<id du joueur>.
// Joueur : écrit sur <salle>/up et écoute <salle>/p/<son id>.
import { RELAY_URL, ROOM_PREFIX } from '../config.js';
import { randomId } from './common.js';

export const roomTopic = code => ROOM_PREFIX + code;

// handlers : { onStatus(ok, detail), onMessage(obj), subscribeTo: [topics] }
export function openRelay({ topics, onStatus, onMessage }) {
  if (typeof mqtt === 'undefined') { onStatus(false, 'load'); return null; }
  const client = mqtt.connect(RELAY_URL, {
    clientId: 'bm_' + randomId(14), clean: true, keepalive: 30,
    reconnectPeriod: 3000, connectTimeout: 10000, resubscribe: true
  });
  client.on('connect', () => {
    client.subscribe(topics, { qos: 1 }, err => onStatus(!err, err ? 'subscribe' : ''));
  });
  client.on('reconnect', () => onStatus(false, 'reconnect'));
  client.on('offline', () => onStatus(false, 'offline'));
  client.on('error', () => onStatus(false, 'error'));
  client.on('message', (topic, payload) => {
    let d;
    try { d = JSON.parse(new TextDecoder().decode(payload)); } catch { return; }
    if (d && typeof d === 'object') onMessage(d, topic);
  });
  return {
    get connected() { return client.connected; },
    send(topic, obj) { client.publish(topic, JSON.stringify(obj), { qos: 1 }); },
    close() { try { client.end(true); } catch { } }
  };
}
