import net from "node:net";
import tls from "node:tls";

export class EmailNotConfiguredError extends Error {
  constructor(
    message = "Email delivery is not configured. Set RESEND_API_KEY or SMTP_HOST, SMTP_USER, SMTP_PASS, and MAIL_FROM.",
  ) {
    super(message);
    this.name = "EmailNotConfiguredError";
  }
}

export class EmailDeliveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailDeliveryError";
  }
}

export interface SendMailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface SendMailResult {
  provider: "resend" | "smtp";
  messageId?: string;
}

export function isEmailConfigured(): boolean {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const smtpHost = process.env.SMTP_HOST?.trim();
  const mailFrom = (process.env.MAIL_FROM || process.env.SMTP_FROM || process.env.SMTP_USER)?.trim();
  return Boolean(mailFrom && (resendKey || smtpHost));
}

async function sendViaResend(input: SendMailInput, apiKey: string, from: string): Promise<SendMailResult> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject: input.subject,
      text: input.text,
      ...(input.html ? { html: input.html } : {}),
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const payload = (await res.json().catch(() => null)) as { id?: string; message?: string; error?: string } | null;
  if (!res.ok) {
    throw new EmailDeliveryError(
      payload?.message || payload?.error || `Resend returned HTTP ${res.status}`,
    );
  }
  return { provider: "resend", messageId: payload?.id };
}

function readSmtpResponse(socket: net.Socket | tls.TLSSocket): Promise<{ code: number; text: string }> {
  return new Promise((resolve, reject) => {
    let buffer = "";
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split(/\r?\n/);
      // Multi-line SMTP responses have '-' after the 3-digit code; final line has ' '.
      for (let i = 0; i < lines.length - 1; i++) {
        const line = lines[i];
        if (/^\d{3} /.test(line)) {
          cleanup();
          resolve({ code: Number.parseInt(line.slice(0, 3), 10), text: buffer.trim() });
          return;
        }
      }
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const onTimeout = () => {
      cleanup();
      reject(new EmailDeliveryError("SMTP connection timed out"));
    };
    const cleanup = () => {
      socket.off("data", onData);
      socket.off("error", onError);
      socket.off("timeout", onTimeout);
    };
    socket.on("data", onData);
    socket.on("error", onError);
    socket.on("timeout", onTimeout);
  });
}

async function sendSmtpCommand(
  socket: net.Socket | tls.TLSSocket,
  command: string,
  expectedCodes: number[],
): Promise<string> {
  socket.write(`${command}\r\n`);
  const resp = await readSmtpResponse(socket);
  if (!expectedCodes.includes(resp.code)) {
    throw new EmailDeliveryError(`SMTP error (${resp.code}): ${resp.text}`);
  }
  return resp.text;
}

async function sendViaSmtp(input: SendMailInput, from: string): Promise<SendMailResult> {
  const host = process.env.SMTP_HOST?.trim() || "";
  const port = Number.parseInt(process.env.SMTP_PORT || "587", 10);
  const user = process.env.SMTP_USER?.trim() || "";
  const pass = (process.env.SMTP_PASSWORD || process.env.SMTP_PASS)?.trim() || "";
  const secure = process.env.SMTP_SECURE === "true" || port === 465;

  let socket: net.Socket | tls.TLSSocket = secure
    ? tls.connect({ host, port, servername: host })
    : net.connect({ host, port });

  socket.setTimeout(15_000);

  try {
    const greeting = await readSmtpResponse(socket);
    if (greeting.code !== 220) {
      throw new EmailDeliveryError(`Unexpected SMTP greeting (${greeting.code}): ${greeting.text}`);
    }

    const ehloText = await sendSmtpCommand(socket, `EHLO nexus-ai.local`, [250]);

    if (!secure && /STARTTLS/i.test(ehloText)) {
      await sendSmtpCommand(socket, "STARTTLS", [220]);
      socket = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const tlsSocket = tls.connect({ socket, servername: host }, () => resolve(tlsSocket));
        tlsSocket.once("error", reject);
      });
      socket.setTimeout(15_000);
      await sendSmtpCommand(socket, `EHLO nexus-ai.local`, [250]);
    }

    if (user && pass) {
      await sendSmtpCommand(socket, "AUTH LOGIN", [334]);
      await sendSmtpCommand(socket, Buffer.from(user).toString("base64"), [334]);
      await sendSmtpCommand(socket, Buffer.from(pass).toString("base64"), [235]);
    }

    const envelopeFrom = from.match(/<([^>]+)>/)?.[1] || from;
    await sendSmtpCommand(socket, `MAIL FROM:<${envelopeFrom}>`, [250]);
    await sendSmtpCommand(socket, `RCPT TO:<${input.to}>`, [250, 251]);
    await sendSmtpCommand(socket, "DATA", [354]);

    const boundary = `nexus_${Date.now().toString(16)}`;
    const safeSubject = input.subject.replace(/[\r\n]+/g, " ");
    const headers = [
      `From: ${from}`,
      `To: ${input.to}`,
      `Subject: ${safeSubject}`,
      "MIME-Version: 1.0",
      input.html
        ? `Content-Type: multipart/alternative; boundary="${boundary}"`
        : "Content-Type: text/plain; charset=utf-8",
    ];

    const bodyParts = input.html
      ? [
          `--${boundary}`,
          "Content-Type: text/plain; charset=utf-8",
          "",
          input.text,
          `--${boundary}`,
          "Content-Type: text/html; charset=utf-8",
          "",
          input.html,
          `--${boundary}--`,
        ]
      : [input.text];

    const message = [...headers, "", ...bodyParts]
      .join("\r\n")
      .replace(/^\./gm, "..");

    socket.write(`${message}\r\n.\r\n`);
    const dataResp = await readSmtpResponse(socket);
    if (dataResp.code !== 250) {
      throw new EmailDeliveryError(`SMTP DATA rejected (${dataResp.code}): ${dataResp.text}`);
    }

    socket.write("QUIT\r\n");
    return { provider: "smtp" };
  } finally {
    socket.destroy();
  }
}

export async function sendMail(input: SendMailInput): Promise<SendMailResult> {
  const from = (process.env.MAIL_FROM || process.env.SMTP_FROM || process.env.SMTP_USER || "").trim();
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const smtpHost = process.env.SMTP_HOST?.trim();

  if (!from || (!resendKey && !smtpHost)) {
    throw new EmailNotConfiguredError();
  }

  if (resendKey) {
    return sendViaResend(input, resendKey, from);
  }

  return sendViaSmtp(input, from);
}
