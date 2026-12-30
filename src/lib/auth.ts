import "server-only";

import { randomBytes } from "node:crypto";
import { cache } from "react";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { Role, type StreetRole } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { spendTimeLikeAVerification, verifyPassword } from "@/lib/passwords";
import {
  createSessionToken,
  readSessionToken,
  SESSION_COOKIE,
  SESSION_MAX_AGE,
} from "@/lib/session";
import { streetCan, type StreetPermission } from "@/lib/street/access";

/** Zalogowana osoba razem z tym, co jej wolno. Zawsze liczona z aktualnych danych z bazy. */
export type SessionUser = {
  id: string;
  login: string;
  name: string;
  role: Role;
  isAdmin: boolean;
  /**
   * Konto klienta haftów (id klienta z bazy haftów). Klient widzi tylko swoje
   * zlecenia pod /moje-zlecenia — wszystkie uprawnienia pracownika ma wyłączone.
   */
  clientId: string | null;
  /** Dostęp do bazy haftów. */
  canUseEmbroidery: boolean;
  /** Dostęp do trasy pralni. */
  canUseLaundry: boolean;
  /** Dostęp do rejestratora czasu pracy. */
  canUseTimeclock: boolean;
  /** Dostęp do listy obecności Brzozów. */
  canUseAttendance: boolean;
  /** Dostęp do aplikacji „Pralnia Sanok”. */
  canUseLaundrySanok: boolean;
  /** Dostęp do aplikacji „STREET AUTONOMY”. */
  canUseStreetAutonomy: boolean;
  /** Konto tylko do STREET AUTONOMY; co tam wolno, mówi `streetCan`. */
  streetRole: StreetRole | null;
  /** Kierownik pralni (lub administrator): klienci, asortyment i grafik pralni, bez cen. */
  canManageLaundry: boolean;
  /** Kierowca pralni (lub administrator): trasa z wydawaniem prania z magazynu. */
  canDriveLaundry: boolean;
  /** Wpisuje wyprane pranie na magazyn: pracownik pralni, kierownik, administrator — ale nie sam kierowca. */
  canStockLaundry: boolean;
  /** Dodawanie i edycja haftów, klientów i nici. */
  canManage: boolean;
  /** Ceny, wartości i podsumowania finansowe. */
  canSeeMoney: boolean;
};

function toSessionUser(user: {
  id: string;
  login: string;
  name: string;
  role: Role;
  canManageRealizations: boolean;
  canUseEmbroidery: boolean;
  canUseLaundry: boolean;
  isLaundryManager: boolean;
  isLaundryDriver: boolean;
  canUseTimeclock: boolean;
  canUseAttendance: boolean;
  canUseLaundrySanok: boolean;
  canUseStreetAutonomy: boolean;
  streetRole: StreetRole | null;
  clientId: string | null;
}): SessionUser {
  if (user.clientId || user.streetRole) {
    // Konto klienta i konto STREET AUTONOMY nigdy nie dostają uprawnień pracownika — niezależnie od
    // tego, co zostało w kolumnach z domyślnymi wartościami.
    return {
      id: user.id,
      login: user.login,
      name: user.name,
      role: Role.EMPLOYEE,
      isAdmin: false,
      clientId: user.clientId,
      canUseEmbroidery: false,
      canUseLaundry: false,
      canManageLaundry: false,
      canDriveLaundry: false,
      canStockLaundry: false,
      canUseTimeclock: false,
      canUseAttendance: false,
      canUseLaundrySanok: false,
      canUseStreetAutonomy: !user.clientId,
      streetRole: user.clientId ? null : user.streetRole,
      canManage: false,
      canSeeMoney: false,
    };
  }

  const isAdmin = user.role === Role.ADMIN;
  const canUseEmbroidery = isAdmin || user.canUseEmbroidery;
  const canUseLaundry = isAdmin || user.canUseLaundry;

  return {
    id: user.id,
    login: user.login,
    name: user.name,
    role: user.role,
    isAdmin,
    clientId: null,
    canUseEmbroidery,
    canUseLaundry,
    canManageLaundry: isAdmin || (canUseLaundry && user.isLaundryManager),
    canDriveLaundry: isAdmin || (canUseLaundry && user.isLaundryDriver),
    canStockLaundry: isAdmin || (canUseLaundry && (user.isLaundryManager || !user.isLaundryDriver)),
    canUseTimeclock: isAdmin || user.canUseTimeclock,
    canUseAttendance: isAdmin || user.canUseAttendance,
    canUseLaundrySanok: isAdmin || user.canUseLaundrySanok,
    canUseStreetAutonomy: isAdmin || user.canUseStreetAutonomy,
    streetRole: null,
    canManage: isAdmin || (canUseEmbroidery && user.canManageRealizations),
    canSeeMoney: isAdmin,
  };
}

export function normalizeLogin(login: string) {
  return login.trim().toLowerCase();
}

/**
 * Hasz z APP_PASSWORD_HASH. W panelu Vercel łatwo wkleić go razem z
 * cudzysłowami albo z przedrostkiem `APP_PASSWORD_HASH=` (tak wypisuje go
 * `npm run haslo`), więc te dodatki obcinamy.
 */
function recoveryHash() {
  const raw = (process.env.APP_PASSWORD_HASH ?? "").trim().replace(/^APP_PASSWORD_HASH=/, "");
  const stored = raw.replace(/^["']|["']$/g, "").trim();

  return stored.startsWith("scrypt:") ? stored : null;
}

/**
 * Pierwsze logowanie i odzyskanie dostępu administratora. Loginem `admin`
 * (albo ADMIN_LOGIN) i hasłem, z którego powstał APP_PASSWORD_HASH:
 *
 * - zakłada się konto administratora, jeśli takiego loginu nie ma,
 * - albo istniejące konto o tym loginie dostaje to hasło, zostaje włączone
 *   i ma rolę administratora (gdy ktoś zapomniał hasła).
 *
 * Działa tylko, dopóki zmienna jest ustawiona — po zalogowaniu należy ją
 * usunąć z Vercel i zmienić hasło w „Moje konto".
 */
async function recoverAdmin(login: string, password: string) {
  const stored = recoveryHash();
  const adminLogin = normalizeLogin(process.env.ADMIN_LOGIN ?? "admin");

  if (!stored || login !== adminLogin) return null;
  if (!verifyPassword(password, stored)) return null;

  const admin = await prisma.user.upsert({
    where: { login },
    create: {
      login,
      name: "Administrator",
      passwordHash: stored,
      role: Role.ADMIN,
      canManageRealizations: true,
    },
    update: { passwordHash: stored, role: Role.ADMIN, active: true, clientId: null, streetRole: null },
    select: { id: true },
  });

  return admin.id;
}

/** Zwraca id konta po poprawnym loginie i haśle albo `null`. Nie zdradza, co było złe. */
export async function authenticate(loginInput: string, password: string) {
  const login = normalizeLogin(loginInput);

  const user = await prisma.user.findUnique({
    where: { login },
    select: { id: true, passwordHash: true, active: true },
  });

  if (!user) {
    spendTimeLikeAVerification(password);
    return recoverAdmin(login, password);
  }

  if (verifyPassword(password, user.passwordHash) && user.active) return user.id;

  return recoverAdmin(login, password);
}

export async function startSession(userId: string) {
  const jar = await cookies();

  jar.set(SESSION_COOKIE, await createSessionToken(userId), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export async function endSession() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

/**
 * Zalogowana osoba albo `null`. Za każdym razem czyta konto z bazy, więc
 * wyłączenie konta albo zmiana roli działa od razu, a nie dopiero po
 * wygaśnięciu 30-dniowego ciasteczka. `cache` zapobiega ponownemu zapytaniu
 * w obrębie jednego żądania.
 */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const jar = await cookies();
  const session = await readSessionToken(jar.get(SESSION_COOKIE)?.value);

  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      login: true,
      name: true,
      role: true,
      canManageRealizations: true,
      canUseEmbroidery: true,
      canUseLaundry: true,
      isLaundryManager: true,
      isLaundryDriver: true,
      canUseTimeclock: true,
      canUseAttendance: true,
      canUseLaundrySanok: true,
      canUseStreetAutonomy: true,
      streetRole: true,
      clientId: true,
      active: true,
    },
  });

  if (!user || !user.active) return null;

  return toSessionUser(user);
});

// Sprawdzenia uprawnień muszą być w każdej stronie i akcji, a nie tylko w
// layoucie — layouty nie renderują się ponownie przy nawigacji, a akcje
// serwerowe to publiczne endpointy, które da się wywołać bez interfejsu.

export async function requireUser() {
  const user = await getCurrentUser();

  if (!user) redirect("/login");

  return user;
}

/** Wymaga konta klienta haftów. Pracownik trafia do ekranu wyboru aplikacji. */
export async function requireClient() {
  const user = await requireUser();

  if (!user.clientId) redirect("/");

  return { ...user, clientId: user.clientId };
}

/** Wymaga dostępu do bazy haftów. Bez niego — powrót do ekranu wyboru aplikacji. */
export async function requireEmbroideryUser() {
  const user = await requireUser();

  if (!user.canUseEmbroidery) redirect("/?brak=hafty");

  return user;
}

/** Wymaga dostępu do aplikacji „Pralnia Sanok”. Bez niego — powrót do ekranu wyboru aplikacji. */
export async function requireLaundrySanokUser() {
  const user = await requireUser();

  if (!user.canUseLaundrySanok) redirect("/?brak=pralnia-sanok");

  return user;
}

/**
 * Wymaga dostępu do aplikacji „STREET AUTONOMY”, a w niej podanego uprawnienia.
 * Bez dostępu — powrót do ekranu wyboru aplikacji, bez uprawnienia — na jej początek.
 */
export async function requireStreetAutonomyUser(permission?: StreetPermission) {
  const user = await requireUser();

  if (!user.canUseStreetAutonomy) redirect("/?brak=street-autonomy");
  if (permission && !streetCan(user, permission)) redirect("/street-autonomy");

  return user;
}

/** Wymaga prawa do dodawania i edycji haftów, klientów i nici. */
export async function requireManager() {
  const user = await requireEmbroideryUser();

  if (!user.canManage) redirect("/pulpit?brak=uprawnien");

  return user;
}

export async function requireAdmin() {
  const user = await requireUser();

  if (!user.isAdmin) redirect("/pulpit?brak=uprawnien");

  return user;
}

/**
 * Opóźnia odpowiedź po błędnym haśle o losowe 250–600 ms. Na serverless nie da
 * się trzymać licznika prób w pamięci, więc to tylko spowolnienie zgadywania,
 * a nie pełny rate limit.
 */
export async function delayFailedLogin() {
  const ms = 250 + (randomBytes(1)[0] / 255) * 350;
  await new Promise((resolve) => setTimeout(resolve, ms));
}
