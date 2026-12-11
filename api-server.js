import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import createOrderHandler from './api/create-order.js';
import verifyPaymentHandler from './api/verify-payment.js';
import adminEbooksHandler from './api/admin-ebooks.js';
import adminUploadHandler from './api/admin-upload.js';
import usQuoteHandler from './api/us-quote.js';
import contactHandler from './api/contact.js';
import privacyRequestHandler from './api/privacy-request.js';
import consoleInviteHandler from './api/console-invite.js';
import consoleRemindersHandler from './api/console-reminders.js';
import consoleDocumentsHandler from './api/console-documents.js';

dotenv.config();

const app = express();
const port = 5174;

app.use(cors());
app.use(express.json({ limit: '4mb' })); // Parses application/json bodies

// Map Vercel serverless endpoints to Express routes
app.post('/api/create-order', (req, res) => {
  createOrderHandler(req, res);
});

app.post('/api/verify-payment', (req, res) => {
  verifyPaymentHandler(req, res);
});

app.all('/api/admin-ebooks', (req, res) => {
  adminEbooksHandler(req, res);
});

app.all('/api/admin-upload', (req, res) => {
  adminUploadHandler(req, res);
});

app.post('/api/us-quote', (req, res) => {
  usQuoteHandler(req, res);
});

app.post('/api/contact', (req, res) => {
  contactHandler(req, res);
});

app.post('/api/privacy-request', (req, res) => {
  privacyRequestHandler(req, res);
});

app.all('/api/console-invite', (req, res) => {
  consoleInviteHandler(req, res);
});

app.all('/api/console-reminders', (req, res) => {
  consoleRemindersHandler(req, res);
});

app.all('/api/console-documents', (req, res) => {
  consoleDocumentsHandler(req, res);
});

app.listen(port, () => {
  console.log(`Local API Mock Server running at http://localhost:${port}`);
});
