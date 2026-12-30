import "dotenv/config";
import { randomBytes } from "node:crypto";
import { db } from "../src/lib/db";
import { hashPassword } from "../src/lib/auth/password";

// The first login for an empty database (e.g. the staging copy), runnable
// from cPanel's "Run JS script" button, which can't pass arguments: the
// email comes from the ADMIN_EMAIL environment variable. Refuses to do
// anything if the database already has any user, so it can never touch the
// live CRM's accounts. Prints a one-time password to change after signing in.
async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    console.error("Set ADMIN_EMAIL in the app's environment variables first.");
    process.exit(1);
  }
  if ((await db.user.count()) > 0) {
    console.error("This database already has users — nothing done.");
    process.exit(1);
  }
  const password = randomBytes(12).toString("base64url");
  await db.user.create({ data: { email, name: process.env.ADMIN_NAME?.trim() || "Admin", role: "ADMIN", passwordHash: await hashPassword(password) } });
  console.log(`Created admin ${email}`);
  console.log(`One-time password: ${password}`);
  console.log("(shown once — sign in and change it)");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
