# DIBS Life OS

## Automatic WhatsApp reminders

The included `server.js` schedules appointment reminders and sends them through Twilio WhatsApp.

1. Create a Twilio account and enable a WhatsApp sender.
2. Add these Render environment variables:
   - `TWILIO_ACCOUNT_SID`
   - `TWILIO_AUTH_TOKEN`
   - `TWILIO_WHATSAPP_FROM`
   - `ALLOWED_ORIGIN=https://callee400me-alt.github.io`
3. Deploy this folder to Render using `render.yaml`.
4. Open DIBS Life OS and choose **ربط خادم التذكير**.
5. Enter the Render service URL, for example `https://dibs-life-os-reminders.onrender.com`.
6. Add or re-save an appointment with a phone number and reminder minutes.

Twilio and Meta require recipient opt-in and approved WhatsApp templates for production messaging. WhatsApp Sandbox senders are for testing only.
