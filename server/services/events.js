import { EventEmitter } from 'node:events';
export const events = new EventEmitter();
events.setMaxListeners(200);
export function publish(table, eventType, row, old = {}, eventId) { events.emit('change', { table, eventType, new: row, old, event_id: eventId }); }
