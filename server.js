import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';

const port = Number(process.env.PORT || 3000);
const storageFile = path.resolve(process.env.REMINDER_STORAGE_FILE || './reminders.json');
const allowedOrigin = process.env.ALLOWED_ORIGIN || '*';
let reminders = [];

async function loadReminders() {
  try {
    reminders = JSON.parse(await fs.readFile(storageFile, 'utf8'));
  } catch {
    reminders = [];
  }
}

async function saveReminders() {
  await fs.writeFile(storageFile, JSON.stringify(reminders, null, 2));
}

function normalizePhone(phone) {
  let number = String(phone || '').replace(/[^0-9]/g, '');
  if (number.startsWith('0') && number.length === 10) number = `212${number.slice(1)}`;
  return number ? `+${number.replace(/^\+/, '')}` : '';
}

function appointmentDate(reminder) {
  const date = new Date(`${reminder.date}T${reminder.time}:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

async function readJson(request) {
  let body = '';
  for await (const chunk of request) body += chunk;
  if (!body) return {};
  return JSON.parse(body);
}

function sendJson(response, status, value, request) {
  const origin = request?.headers.origin;
  const corsOrigin = allowedOrigin === '*' ? '*' : (origin === allowedOrigin ? allowedOrigin : '');
  response.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': corsOrigin,
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS'
  });
  response.end(JSON.stringify(value));
}

async function sendTwilioMessage(reminder) {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_WHATSAPP_FROM;
  if (!accountSid || !authToken || !from) throw new Error('Twilio environment variables are missing');

  const to = normalizePhone(reminder.phone);
  const message = `السلام عليكم ${reminder.name}، تذكير بموعدكم يوم ${reminder.date} على الساعة ${reminder.time}. شكرا.`;
  const body = new URLSearchParams({
    From: from.startsWith('whatsapp:') ? from : `whatsapp:${from}`,
    To: `whatsapp:${to}`,
    Body: message
  });
  const authorization = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${authorization}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body
  });
  if (!response.ok) {
    throw new Error(`Twilio returned ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

async function checkReminders() {
  const now = new Date();
  let changed = false;
  for (const reminder of reminders) {
    if (reminder.sent) continue;
    const appointment = appointmentDate(reminder);
    if (!appointment) continue;
    const dueAt = new Date(appointment.getTime() - Number(reminder.reminderMinutes || 20) * 60000);
    if (now >= dueAt && now < appointment) {
      try {
        await sendTwilioMessage(reminder);
        reminder.sent = true;
        reminder.sentAt = now.toISOString();
        console.log(`Reminder sent: ${reminder.id}`);
      } catch (error) {
        reminder.lastError = error.message;
        console.error(`Reminder failed: ${reminder.id}`, error.message);
      }
      changed = true;
    } else if (now >= appointment) {
      reminder.expired = true;
      changed = true;
    }
  }
  if (changed) await saveReminders();
}

await loadReminders();
setInterval(checkReminders, 30 * 1000);
checkReminders();

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);

  if (request.method === 'OPTIONS') {
    sendJson(response, 204, {}, request);
    return;
  }

  if (request.method === 'GET' && url.pathname === '/api/health') {
    sendJson(response, 200, { status: 'ok', reminders: reminders.length }, request);
    return;
  }

  if (request.method === 'GET' && url.pathname === '/api/reminders') {
    sendJson(response, 200, reminders, request);
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/reminders') {
    try {
      const body = await readJson(request);
      if (!body.id || !body.name || !normalizePhone(body.phone) || !body.date || !body.time) {
        sendJson(response, 400, { error: 'Missing reminder fields' }, request);
        return;
      }
      const appointment = appointmentDate(body);
      if (!appointment || appointment <= new Date()) {
        sendJson(response, 400, { error: 'The appointment must be in the future' }, request);
        return;
      }
      const index = reminders.findIndex(reminder => reminder.id === body.id);
      const reminder = {
        id: String(body.id),
        name: String(body.name).slice(0, 160),
        phone: normalizePhone(body.phone),
        date: String(body.date),
        time: String(body.time),
        reminderMinutes: Math.max(0, Math.min(10080, Number(body.reminderMinutes || 20))),
        sent: false
      };
      if (index >= 0) reminders[index] = reminder;
      else reminders.push(reminder);
      await saveReminders();
      sendJson(response, 200, { status: 'scheduled', reminder }, request);
    } catch (error) {
      sendJson(response, 400, { error: error.message }, request);
    }
    return;
  }

  if (request.method === 'DELETE' && url.pathname === '/api/reminders') {
    try {
      const body = await readJson(request);
      reminders = reminders.filter(reminder => reminder.id !== body.id);
      await saveReminders();
      sendJson(response, 200, { status: 'deleted' }, request);
    } catch (error) {
      sendJson(response, 400, { error: error.message }, request);
    }
    return;
  }

  sendJson(response, 404, { error: 'Not found' }, request);
});

server.listen(port, () => {
  console.log(`DIBS reminder server listening on port ${port}`);
});
