require("dotenv").config();
const nodemailer = require("nodemailer");

async function main() {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_TO } = process.env;

  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASS || !SMTP_TO) {
    throw new Error("Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS e SMTP_TO no .env.");
  }

  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT),
    secure: SMTP_SECURE !== "false",
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  });

  await transporter.verify();

  await transporter.sendMail({
    from: `"Teste Sistema" <${SMTP_USER}>`,
    to: SMTP_TO,
    subject: "Teste SMTP",
    html: "<h1>Funcionou!</h1>",
  });

  console.log("Email enviado com sucesso!");
}

main().catch(console.error);
