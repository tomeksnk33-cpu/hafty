"use client";

import Link from "next/link";
import { useState } from "react";

import { FormError, FormField, SubmitButton } from "@/components/form-field";
import { useFormSubmit } from "@/lib/use-form-submit";
import { STREET_ROLES } from "@/lib/street/access";
import type { AccountType, FormState } from "@/lib/validation";

export type UserDefaults = {
  name: string;
  login: string;
  role: AccountType;
  canManageRealizations: boolean;
  canUseEmbroidery: boolean;
  canUseLaundry: boolean;
  isLaundryManager: boolean;
  isLaundryDriver: boolean;
  canUseTimeclock: boolean;
  canUseAttendance: boolean;
  canUseLaundrySanok: boolean;
  canUseStreetAutonomy: boolean;
  active: boolean;
};

export const emptyUser: UserDefaults = {
  name: "",
  login: "",
  role: "EMPLOYEE",
  canManageRealizations: false,
  canUseEmbroidery: true,
  canUseLaundry: true,
  isLaundryManager: false,
  isLaundryDriver: false,
  canUseTimeclock: true,
  canUseAttendance: false,
  canUseLaundrySanok: false,
  canUseStreetAutonomy: false,
  active: true,
};

// Bez znaków łatwych do pomylenia (0/O, 1/l/I), bo hasło zwykle się komuś dyktuje.
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generatePassword(length = 12) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);

  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

export function UserForm({
  action,
  defaults,
  mode,
  isSelf = false,
  submitLabel,
  cancelHref,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  defaults: UserDefaults;
  mode: "create" | "edit";
  /** Edytowane jest własne konto administratora — nie wolno go wyłączyć ani zdegradować. */
  isSelf?: boolean;
  submitLabel: string;
  cancelHref: string;
}) {
  const { state, onSubmit, pending } = useFormSubmit(action);
  const [role, setRole] = useState(defaults.role);
  const [password, setPassword] = useState("");
  const [embroidery, setEmbroidery] = useState(defaults.canUseEmbroidery);
  const [laundry, setLaundry] = useState(defaults.canUseLaundry);

  const isAdmin = role === "ADMIN";
  const street = role === "ADMIN" || role === "EMPLOYEE" ? null : STREET_ROLES[role];

  return (
    <form onSubmit={onSubmit} className="card space-y-5 p-6">
      <FormError message={state?.message} />

      <div className="grid gap-5 sm:grid-cols-2">
        <FormField label="Imię i nazwisko" name="name" errors={state?.errors}>
          <input
            id="name"
            name="name"
            defaultValue={defaults.name}
            required
            autoFocus
            className="input"
            placeholder="np. Anna Kowalska"
          />
        </FormField>

        <FormField
          label="Login"
          name="login"
          hint="Małe litery, cyfry, kropka, myślnik lub podkreślenie."
          errors={state?.errors}
        >
          <input
            id="login"
            name="login"
            defaultValue={defaults.login}
            required
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="off"
            className="input"
            placeholder="np. anna.k"
          />
        </FormField>
      </div>

      <FormField
        label={mode === "create" ? "Hasło" : "Nowe hasło"}
        name="password"
        hint={
          mode === "create"
            ? "Co najmniej 8 znaków. Przekaż je pracownikowi — po zalogowaniu może je zmienić w zakładce z imieniem."
            : "Zostaw puste, żeby nie zmieniać. Wpisane zastąpi dotychczasowe hasło."
        }
        errors={state?.errors}
      >
        <div className="flex gap-2">
          <input
            id="password"
            name="password"
            type="text"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required={mode === "create"}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="input font-mono"
          />
          <button
            type="button"
            onClick={() => setPassword(generatePassword())}
            className="btn-secondary shrink-0"
          >
            Wygeneruj
          </button>
        </div>
      </FormField>

      <fieldset className="space-y-3">
        <legend className="field-label">Uprawnienia</legend>

        <FormField label="Rola" name="role" errors={state?.errors}>
          <select
            id="role"
            name="role"
            value={role}
            onChange={(event) => setRole(event.target.value as UserDefaults["role"])}
            disabled={isSelf}
            className="input"
          >
            <option value="EMPLOYEE">Pracownik — prowadzi własny dziennik pracy</option>
            <option value="ADMIN">Administrator — wszystko, w tym konta i ceny</option>
            <optgroup label="Tylko STREET AUTONOMY">
              {Object.entries(STREET_ROLES).map(([value, { label }]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </optgroup>
          </select>
          {/* Wyszarzone pole nie jest wysyłane, więc rolę własnego konta przekazujemy ukryte. */}
          {isSelf ? <input type="hidden" name="role" value={role} /> : null}
        </FormField>

        {street ? <p className="text-sm text-muted">{street.hint}</p> : null}

        {/* Konto STREET AUTONOMY nie ma innych uprawnień do wyboru; ukryte pola nie idą do serwera. */}
        {street ? null : (
          <>
            <div>
              <p className="mb-1.5 text-sm font-medium">Dostęp do aplikacji</p>
              <div className="overflow-hidden rounded-lg border border-line">
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-line">
                    {[
                      {
                        name: "canUseEmbroidery",
                        label: "Baza haftów",
                        hint: "Realizacje, nici i dziennik pracy.",
                        checked: isAdmin || embroidery,
                        onChange: setEmbroidery,
                      },
                      {
                        name: "canUseLaundry",
                        label: "Trasa pralni",
                        hint: "Wpisywanie wypranego prania na magazyn (głosem albo dotykiem).",
                        checked: isAdmin || laundry,
                        onChange: setLaundry,
                      },
                      {
                        name: "canUseTimeclock",
                        label: "Rejestrator czasu pracy",
                        hint: "Wejścia i wyjścia z rozpoznawaniem twarzy, prace i normy. Np. tablet przy drzwiach.",
                        defaultChecked: defaults.canUseTimeclock,
                      },
                      {
                        name: "canUseAttendance",
                        label: "Lista Obecności Brzozów",
                        hint: "Głosowe rozpoczynanie i kończenie pracy. Np. telefon lub tablet w zakładzie.",
                        defaultChecked: defaults.canUseAttendance,
                      },
                      {
                        name: "canUseLaundrySanok",
                        label: "Pralnia Sanok",
                        hint: "Aplikacja pralni w Sanoku.",
                        defaultChecked: defaults.canUseLaundrySanok,
                      },
                      {
                        name: "canUseStreetAutonomy",
                        label: "STREET AUTONOMY",
                        hint: "Modele, logo i kolekcje ubrań z wymiarami dla wykonawcy.",
                        defaultChecked: defaults.canUseStreetAutonomy,
                      },
                    ].map((app) => (
                      <tr key={app.name}>
                        <td className="px-3 py-2.5">
                          <label htmlFor={app.name} className="block">
                            <span className="font-medium">{app.label}</span>
                            <span className="block text-xs text-muted">{app.hint}</span>
                          </label>
                        </td>
                        <td className="w-16 px-3 py-2.5 text-center">
                          {isAdmin ? (
                            <input type="checkbox" checked disabled readOnly className="size-4 accent-accent" />
                          ) : (
                            <input
                              id={app.name}
                              type="checkbox"
                              name={app.name}
                              {...("onChange" in app
                                ? { checked: app.checked, onChange: (event) => app.onChange!(event.target.checked) }
                                : { defaultChecked: app.defaultChecked })}
                              className="size-4 accent-accent"
                            />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="field-hint">
                {isAdmin
                  ? "Administrator ma dostęp do wszystkich aplikacji."
                  : "Osoba widzi na ekranie startowym tylko zaznaczone aplikacje."}
              </p>
              {state?.errors?.access ? <p className="field-error">{state.errors.access[0]}</p> : null}
            </div>

            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                name="canManageRealizations"
                defaultChecked={defaults.canManageRealizations}
                disabled={isAdmin || !embroidery}
                className="mt-0.5 size-4 accent-accent"
              />
              <span>
                Może dodawać i edytować hafty, klientów i nici
                <span className="block text-xs text-muted">
                  {isAdmin
                    ? "Administrator ma wszystkie uprawnienia."
                    : !embroidery
                      ? "Wymaga dostępu do bazy haftów."
                      : "Nie daje wglądu w ceny ani w konta innych osób."}
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                name="isLaundryManager"
                defaultChecked={defaults.isLaundryManager}
                disabled={isAdmin || !laundry}
                className="mt-0.5 size-4 accent-accent"
              />
              <span>
                Kierownik pralni
                <span className="block text-xs text-muted">
                  {isAdmin
                    ? "Administrator ma wszystkie uprawnienia."
                    : !laundry
                      ? "Wymaga dostępu do trasy pralni."
                      : "Dodaje i zmienia klientów, asortyment i trasy pralni, poprawia stan magazynu, widzi grafik i historię tras. Nie widzi i nie zmienia cen."}
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                name="isLaundryDriver"
                defaultChecked={defaults.isLaundryDriver}
                disabled={isAdmin || !laundry}
                className="mt-0.5 size-4 accent-accent"
              />
              <span>
                Kierowca pralni
                <span className="block text-xs text-muted">
                  {isAdmin
                    ? "Administrator ma wszystkie uprawnienia."
                    : !laundry
                      ? "Wymaga dostępu do trasy pralni."
                      : "Wybiera trasę, zabiera wyprane pranie z magazynu i wysyła trasę. Nie wpisuje prania na magazyn (chyba że jest też kierownikiem)."}
                </span>
              </span>
            </label>

          </>
        )}

        {mode === "edit" ? (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              name="active"
              defaultChecked={defaults.active}
              disabled={isSelf}
              className="mt-0.5 size-4 accent-accent"
            />
            <span>
              Konto aktywne
              <span className="block text-xs text-muted">
                {isSelf
                  ? "Własnego konta nie możesz wyłączyć."
                  : "Wyłączona osoba nie może się zalogować, a jej wpisy w dzienniku zostają."}
              </span>
            </span>
            {isSelf ? <input type="hidden" name="active" value="on" /> : null}
          </label>
        ) : null}
      </fieldset>

      <div className="flex gap-2 pt-1">
        <SubmitButton label={submitLabel} pending={pending} />
        <Link href={cancelHref} className="btn-secondary">
          Anuluj
        </Link>
      </div>
    </form>
  );
}
