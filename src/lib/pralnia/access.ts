import "server-only";

import { NextResponse } from "next/server";

import { getCurrentUser, type SessionUser } from "@/lib/auth";

/**
 * Zalogowana osoba z dostępem do trasy pralni albo gotowa odpowiedź z błędem:
 * 401, gdy sesja wygasła (telefon pokaże „Zaloguj się ponownie"), 403, gdy
 * konto nie ma uprawnienia do pralni (albo, przy `admin`, nie jest administratorem;
 * przy `manager` nie jest kierownikiem pralni ani administratorem).
 */
export async function laundryUser({ admin = false, manager = false, driver = false } = {}): Promise<
  { user: SessionUser; denied?: never } | { user?: never; denied: NextResponse }
> {
  const user = await getCurrentUser();

  if (!user) {
    return { denied: NextResponse.json({ error: "Zaloguj się ponownie." }, { status: 401 }) };
  }

  if (!user.canUseLaundry) {
    return {
      denied: NextResponse.json({ error: "Nie masz dostępu do trasy pralni." }, { status: 403 }),
    };
  }

  if (admin && !user.isAdmin) {
    return {
      denied: NextResponse.json({ error: "To może zrobić tylko administrator." }, { status: 403 }),
    };
  }

  if (manager && !user.canManageLaundry) {
    return {
      denied: NextResponse.json(
        { error: "To może zrobić tylko kierownik pralni albo administrator." },
        { status: 403 },
      ),
    };
  }

  if (driver && !user.canDriveLaundry) {
    return {
      denied: NextResponse.json({ error: "Trasę może wysłać tylko kierowca albo administrator." }, { status: 403 }),
    };
  }

  return { user };
}

/**
 * Stałe hasło usuwania tras i wpisów magazynu (tylko administrator). Chroni przed
 * przypadkowym kliknięciem, to nie zabezpieczenie konta.
 */
export const DELETE_PASSWORD = "aaa";
