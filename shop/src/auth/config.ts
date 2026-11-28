import CredentialsProvider from "next-auth/providers/credentials";
import type { Session, User } from "next-auth";
import type { JWT } from "next-auth/jwt";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const signInSchema = z.object({
    email: z.string().email(),
    password: z.string().min(8)
});

/**
 * Syncro Shop buyers sign in with email and password against ShopCustomer,
 * a table separate from POS staff (User). Sessions are JWT only: no adapter
 * writes to the POS tables.
 */
export const authOptions = {
    secret: process.env.NEXTAUTH_SECRET,
    session: { strategy: "jwt" as const },
    pages: {
        signIn: "/login"
    },
    providers: [
        CredentialsProvider({
            name: "Credentials",
            credentials: {
                email: { label: "Email", type: "email" },
                password: { label: "Password", type: "password" }
            },
            async authorize(credentials) {
                const parsed = signInSchema.safeParse(credentials);
                if (!parsed.success)
                    return null;
                const customer = await prisma.shopCustomer.findUnique({
                    where: { email: parsed.data.email.toLowerCase() }
                });
                if (!customer)
                    return null;
                const isValid = await bcrypt.compare(parsed.data.password, customer.passwordHash);
                if (!isValid)
                    return null;
                return { id: customer.id, name: customer.name, email: customer.email };
            }
        })
    ],
    callbacks: {
        async jwt({ token, user }: { token: JWT; user?: User }) {
            if (user?.id)
                token.customerId = user.id;
            return token;
        },
        async session({ session, token }: { session: Session; token: JWT }) {
            if (session.user && typeof token.customerId === "string")
                (session.user as Session["user"] & { id?: string }).id = token.customerId;
            return session;
        }
    }
};
