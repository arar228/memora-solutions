import { createHash, randomUUID } from 'node:crypto';
import { canStoreMessages, getState, readStateSnapshot, updateState } from './admin-store.js';
import { KANBAN_LIMITS, cloneDefaultKanbanBoard, formatInquiry, MAX_MESSAGE_LENGTH } from '../src/data/kanbanConfig.js';

export const KANBAN_BOARD_KEY = 'kanban_board_v2';
export const KANBAN_MESSAGES_KEY = 'kanban_messages_v1';
export const KANBAN_MESSAGE_MODES = new Set(['general', 'personal']);

const MAX_CLOSED_TASKS = 250;
const MAX_PUBLIC_MESSAGES = 500;

const cleanLine = (value, max) => String(value || '')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
  .trim()
  .slice(0, max);

export const validClientId = value => typeof value === 'string'
  && /^[a-zA-Z0-9_-]{16,80}$/.test(value);

function cleanTask(task, column) {
  if (!task || typeof task !== 'object') return null;
  const title = cleanLine(task.title, 2000);
  if (!title) return null;
  const dueDate = cleanLine(task.dueDate, 10);
  const [year, month, day] = dueDate.split('-').map(Number);
  const parsedDueDate = new Date(Date.UTC(year, month - 1, day));
  const validDueDate = /^\d{4}-\d{2}-\d{2}$/.test(dueDate)
    && parsedDueDate.getUTCFullYear() === year
    && parsedDueDate.getUTCMonth() === month - 1
    && parsedDueDate.getUTCDate() === day;
  const clean = {
    id: cleanLine(task.id || randomUUID(), 80),
    title,
    dueDate: validDueDate ? dueDate : '',
  };
  if (column === 'closed') {
    const description = cleanLine(task.description, 4000);
    if (description) clean.description = description;
  }
  return clean;
}

export function validateKanbanBoard(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const columns = [
    ['potential', KANBAN_LIMITS.potential],
    ['inProgress', KANBAN_LIMITS.inProgress],
    ['closed', MAX_CLOSED_TASKS],
  ];
  const board = {};
  const ids = new Set();
  for (const [column, limit] of columns) {
    if (!Array.isArray(input[column]) || input[column].length > limit) return null;
    board[column] = [];
    for (const rawTask of input[column]) {
      const task = cleanTask(rawTask, column);
      if (!task || ids.has(task.id)) return null;
      ids.add(task.id);
      board[column].push(task);
    }
  }
  return board;
}

export async function getKanbanBoard() {
  if (!canStoreMessages) throw new Error('STORAGE_UNAVAILABLE');
  const fallback = cloneDefaultKanbanBoard();
  const stored = await getState(KANBAN_BOARD_KEY, fallback);
  return validateKanbanBoard(stored) || fallback;
}

export function boardRevision(board) {
  // Normalise key order after the JSONB round trip.
  return createHash('sha256').update(JSON.stringify(validateKanbanBoard(board))).digest('hex');
}

export async function saveKanbanBoard(board, revision) {
  if (!canStoreMessages) throw new Error('STORAGE_UNAVAILABLE');
  const saved = await updateState(KANBAN_BOARD_KEY, cloneDefaultKanbanBoard(), current => {
    if (revision !== boardRevision(current) && boardRevision(board) !== boardRevision(current)) {
      throw new Error('BOARD_CONFLICT');
    }
    return board;
  });
  return { ...saved, revision: boardRevision(saved.value) };
}

function cleanStoredMessages(input) {
  if (!Array.isArray(input)) return [];
  return input.filter(message => message
    && KANBAN_MESSAGE_MODES.has(message.mode)
    && (message.mode === 'general' || validClientId(message.conversationId)));
}

let inbox;
let expiry;
function clearInbox() {
  clearTimeout(expiry);
  inbox = undefined;
}

export async function getKanbanMessages(mode, conversationId, admin = false) {
  if (!canStoreMessages) throw new Error('STORAGE_UNAVAILABLE');
  const snapshot = await readStateSnapshot(KANBAN_MESSAGES_KEY, [], inbox?.snapshot);
  if (snapshot !== inbox?.snapshot) {
    const messages = cleanStoredMessages(snapshot.value);
    const general = [];
    const personal = new Map();
    for (const message of messages) {
      if (message.mode === 'general') general.push(message);
      else {
        const id = message.conversationId;
        if (!personal.has(id)) personal.set(id, []);
        personal.get(id).push(message);
      }
    }
    clearInbox();
    inbox = { snapshot, messages, general, personal };
    expiry = setTimeout(clearInbox, 60_000);
    expiry.unref?.();
  }
  if (admin) return inbox.messages;
  if (mode === 'general') return inbox.general;
  return mode === 'personal' ? inbox.personal.get(conversationId) || [] : [];
}

export async function appendKanbanMessage({
  mode,
  conversationId = '',
  text,
  name = '',
  author = 'visitor',
  privacyConsentAt = null,
  inquiry,
  submissionId,
}) {
  if (!KANBAN_MESSAGE_MODES.has(mode)) throw new Error('INVALID_MODE');
  if (mode === 'personal' && !validClientId(conversationId)) throw new Error('INVALID_CLIENT');
  if (typeof text !== 'string' || (submissionId !== undefined && !validClientId(submissionId))) {
    throw new Error('INVALID_MESSAGE');
  }
  // Older clients append the contact to a 1200-character task in one string.
  const limit = mode === 'personal' && author === 'visitor' ? MAX_MESSAGE_LENGTH + 270 : MAX_MESSAGE_LENGTH;
  let cleanText = cleanLine(text, limit + 1);
  if (inquiry !== undefined) {
    if (mode !== 'personal' || author !== 'visitor' || !inquiry || typeof inquiry !== 'object') {
      throw new Error('INVALID_MESSAGE');
    }
    cleanText = formatInquiry(cleanText, inquiry);
  }
  const cleanName = cleanLine(name, 40);
  if (!cleanText || cleanText.length < 2 || cleanText.length > limit) throw new Error('INVALID_MESSAGE');
  if (!canStoreMessages) throw new Error('STORAGE_UNAVAILABLE');
  let message = {
    id: randomUUID(),
    mode,
    conversationId: mode === 'personal' ? conversationId : '',
    text: cleanText,
    name: author === 'visitor' ? cleanName : 'Команда Memora',
    author: author === 'manager' ? 'manager' : 'visitor',
    createdAt: new Date().toISOString(),
    ...(inquiry ? { kind: 'project' } : {}),
    ...(submissionId && mode === 'personal' ? { submissionId } : {}),
    ...(author === 'visitor' && privacyConsentAt ? { privacyConsentAt } : {}),
  };
  await updateState(KANBAN_MESSAGES_KEY, [], current => {
    const messages = cleanStoredMessages(current);
    if (message.submissionId) {
      const saved = messages.find(item => item.conversationId === conversationId
        && item.submissionId === submissionId && item.author === message.author);
      if (saved) {
        if (saved.text !== message.text || saved.name !== message.name) throw new Error('INVALID_MESSAGE');
        message = saved;
        return messages;
      }
    }
    if (mode === 'general') {
      const count = messages.reduce((total, item) => total + Number(item.mode === 'general'), 0);
      if (count >= MAX_PUBLIC_MESSAGES) {
        let remove = count - MAX_PUBLIC_MESSAGES + 1;
        return [...messages.filter(item => item.mode !== 'general' || remove-- <= 0), message];
      }
    }
    return [...messages, message];
  });
  clearInbox();
  return message;
}

export async function deleteKanbanMessage(messageId) {
  if (!canStoreMessages) throw new Error('STORAGE_UNAVAILABLE');
  const cleanId = cleanLine(messageId, 80);
  await updateState(KANBAN_MESSAGES_KEY, [], current => (
    cleanStoredMessages(current).filter(message => message.id !== cleanId)
  ));
  clearInbox();
}
