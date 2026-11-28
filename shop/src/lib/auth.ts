import { getServerSession } from "next-auth/next";
import { redirect } from "next/navigation";
import { authOptions } from "@/auth/config";
import { prisma } from "@/lib/prisma";

/** The signed-in Syncro Shop customer, or null. */
export async function getCurrentUser() {
    let session;
    try {
        session = await getServerSession(authOptions);
    }
    catch {
        return null;
    }
    if (!session?.user?.email)
        return null;
    const customer = await prisma.shopCustomer.findUnique({
        where: { email: session.user.email.toLowerCase() }
    });
    return customer
        ? {
            id: customer.id,
            name: customer.name,
            email: customer.email,
            phone: customer.phone,
            image: null as string | null
        }
        : null;
}

export async function requireUser(callbackUrl = "/") {
    const user = await getCurrentUser();
    if (!user)
        redirect(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
    return user;
}
