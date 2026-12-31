import { createTransport } from 'nodemailer';
import type { Config } from './config.js';

export interface Mailer {
  send(to: string, subject: string, text: string): Promise<void>;
}

/** Real email when SMTP is configured; printed to the terminal in development; otherwise unavailable. */
export function createMailer(config: Config): Mailer | null {
  if (config.mail) {
    const { from, smtpUrl } = config.mail;
    const transport = createTransport(smtpUrl);
    return { send: async (to, subject, text) => void (await transport.sendMail({ from, to, subject, text })) };
  }
  if (config.env === 'production') return null;
  return {
    send: async (to, subject, text) => console.log(`\n----- Email to ${to}: ${subject} -----\n${text}-----\n`),
  };
}
