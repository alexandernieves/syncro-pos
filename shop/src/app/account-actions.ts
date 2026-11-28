"use server";

import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const registerSchema = z.object({
  name: z.string().trim().min(2, "Escribe tu nombre").max(120),
  email: z.string().trim().toLowerCase().email("El correo no es válido"),
  phone: z.string().trim().max(30).optional(),
  password: z.string().min(8, "La contraseña debe tener al menos 8 caracteres").max(100),
});

export type RegisterResult = { ok: true } | { ok: false; error: string };

/** Creates a Syncro Shop customer account (not a POS user). */
export async function registerCustomer(_prev: RegisterResult | null, formData: FormData): Promise<RegisterResult> {
  const parsed = registerSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    phone: formData.get("phone") || undefined,
    password: formData.get("password"),
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Revisa los datos" };

  const existing = await prisma.shopCustomer.findUnique({ where: { email: parsed.data.email } });
  if (existing) return { ok: false, error: "Ya existe una cuenta con ese correo. Inicia sesión." };

  await prisma.shopCustomer.create({
    data: {
      name: parsed.data.name,
      email: parsed.data.email,
      phone: parsed.data.phone || null,
      passwordHash: await bcrypt.hash(parsed.data.password, 12),
    },
  });
  return { ok: true };
}
