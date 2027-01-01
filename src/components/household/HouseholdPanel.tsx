"use client";

import React, { useState } from "react";
import {
  ArrowLeftRight,
  Check,
  Copy,
  Database,
  KeyRound,
  Loader2,
  LogOut,
  Users,
} from "lucide-react";
import { useApp } from "@/context/AppContext";

export function HouseholdPanel() {
  const {
    user,
    household,
    userHouseholds,
    repository,
    isDemoMode,
    signOut,
    switchHousehold,
  } = useApp();

  const [copied, setCopied] = useState(false);
  const [inviteInput, setInviteInput] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joinSuccess, setJoinSuccess] = useState<string | null>(null);

  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [switchSuccess, setSwitchSuccess] = useState<string | null>(null);

  const [seeding, setSeeding] = useState(false);
  const [seedMessage, setSeedMessage] = useState<string | null>(null);

  if (!user || !household) {
    return null;
  }

  const memberCount = household.memberIds.length;
  const memberLabel =
    memberCount === 1 ? "1 membro" : `${memberCount} membros`;

  const handleCopyCode = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(household.inviteCode);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = inviteInput.trim().toUpperCase();
    if (!code) {
      setJoinError("Digite um código de convite.");
      return;
    }

    setJoining(true);
    setJoinError(null);
    setJoinSuccess(null);

    try {
      const joined = await repository.joinHouseholdByCode(user, code);
      switchHousehold(joined);
      setInviteInput("");
      setJoinSuccess(`Você entrou em "${joined.name}"!`);
    } catch (err) {
      setJoinError(
        err instanceof Error
          ? err.message
          : "Não foi possível entrar no grupo."
      );
    } finally {
      setJoining(false);
    }
  };

  const handleSelectHousehold = async (targetHouseholdId: string) => {
    if (switchingId || targetHouseholdId === household.id) return;
    setSwitchingId(targetHouseholdId);
    setSwitchError(null);
    setSwitchSuccess(null);

    try {
      const selected = await repository.setActiveHousehold(
        user,
        targetHouseholdId
      );
      switchHousehold(selected);
      setSwitchSuccess(`Grupo ativo alterado para "${selected.name}".`);
    } catch (err) {
      setSwitchError(
        err instanceof Error
          ? err.message
          : "Não foi possível trocar de grupo."
      );
    } finally {
      setSwitchingId(null);
    }
  };

  const handleSeedDemo = async () => {
    if (!repository.seedDemoData) return;
    setSeeding(true);
    setSeedMessage(null);
    try {
      await repository.seedDemoData(household.id, user.uid);
      setSeedMessage("Dados de exemplo (3 meses) carregados com sucesso!");
    } catch (err) {
      setSeedMessage(
        err instanceof Error
          ? err.message
          : "Erro ao carregar dados de exemplo."
      );
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Current Household Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Users className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {household.name}
              </h2>
              <p className="text-sm font-medium text-slate-500">
                {memberLabel}
              </p>
            </div>
          </div>
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
            Ativo
          </span>
        </div>

        {/* Invite code box */}
        <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-4 space-y-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
              Código de convite da família
            </p>
            <p className="mt-0.5 text-xs text-slate-600">
              Compartilhe este código para que outra pessoa acesse as mesmas
              listas e histórico de preços.
            </p>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-3">
            <span
              data-testid="household-invite-code"
              className="font-mono text-xl font-bold tracking-[0.2em] text-slate-900 select-all"
            >
              {household.inviteCode}
            </span>
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-sm font-semibold text-white transition hover:bg-emerald-700 active:scale-[0.98]"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  Copiado!
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  Copiar código
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* My Households Switcher */}
      {userHouseholds.length > 1 && (
        <section
          aria-label="Meus grupos"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
        >
          <div className="flex items-center gap-2.5">
            <ArrowLeftRight
              className="h-5 w-5 text-emerald-600"
              aria-hidden="true"
            />
            <h3 className="text-base font-bold text-slate-900">
              Meus grupos ({userHouseholds.length})
            </h3>
          </div>
          <p className="text-sm text-slate-600">
            Alterne entre as casas das quais você faz parte sem precisar digitar
            o código novamente.
          </p>

          {switchError && (
            <p role="alert" className="text-sm font-medium text-rose-600">
              {switchError}
            </p>
          )}
          {switchSuccess && (
            <p role="status" className="text-sm font-medium text-emerald-700">
              {switchSuccess}
            </p>
          )}

          <ul className="space-y-2">
            {userHouseholds.map((item) => {
              const isCurrent = item.id === household.id;
              const isSwitchingThis = switchingId === item.id;
              const count = item.memberIds.length;
              const countLabel = count === 1 ? "1 membro" : `${count} membros`;

              return (
                <li
                  key={item.id}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 ${
                    isCurrent
                      ? "border-emerald-300 bg-emerald-50/70"
                      : "border-slate-200 bg-white"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-900">
                      {item.name}
                    </p>
                    <p className="text-xs text-slate-500">{countLabel}</p>
                  </div>

                  {isCurrent ? (
                    <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                      Atual
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={Boolean(switchingId)}
                      onClick={() => void handleSelectHousehold(item.id)}
                      aria-label={`Trocar para ${item.name}`}
                      className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 transition hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800 active:scale-[0.98] disabled:opacity-60"
                    >
                      {isSwitchingThis && (
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin"
                          aria-hidden="true"
                        />
                      )}
                      Trocar
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Join another household */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex items-center gap-2.5">
          <KeyRound className="h-5 w-5 text-emerald-600" aria-hidden="true" />
          <h3 className="text-base font-bold text-slate-900">
            Entrar em outro grupo
          </h3>
        </div>
        <p className="text-sm text-slate-600">
          Recebeu um código de convite? Digite abaixo para sincronizar com o
          grupo da sua família.
        </p>

        <form onSubmit={handleJoinSubmit} className="space-y-3">
          <div className="space-y-1.5">
            <label
              htmlFor="invite-code-input"
              className="block text-sm font-medium text-slate-700"
            >
              Código de convite
            </label>
            <input
              id="invite-code-input"
              type="text"
              value={inviteInput}
              onChange={(e) => {
                setInviteInput(e.target.value.toUpperCase());
                setJoinError(null);
              }}
              placeholder="Ex.: ABC123"
              autoCapitalize="characters"
              autoCorrect="off"
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 font-mono text-base uppercase tracking-widest text-slate-900 placeholder:font-sans placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>

          {joinError && (
            <p role="alert" className="text-sm font-medium text-rose-600">
              {joinError}
            </p>
          )}
          {joinSuccess && (
            <p role="status" className="text-sm font-medium text-emerald-700">
              {joinSuccess}
            </p>
          )}

          <button
            type="submit"
            disabled={joining}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white transition hover:bg-slate-800 active:scale-[0.99] disabled:opacity-60"
          >
            {joining && (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            )}
            Entrar no grupo
          </button>
        </form>
      </section>

      {/* Demo Data Helper */}
      {isDemoMode && typeof repository.seedDemoData === "function" && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
          <div className="flex items-center gap-2.5">
            <Database className="h-5 w-5 text-emerald-600" aria-hidden="true" />
            <h3 className="text-base font-bold text-slate-900">
              Explorar com dados reais
            </h3>
          </div>
          <p className="text-sm text-slate-600">
            Carregue 3 meses de compras de exemplo em supermercados brasileiros
            para testar o dashboard de gastos e o histórico de preços.
          </p>

          {seedMessage && (
            <p role="status" className="text-sm font-medium text-emerald-700">
              {seedMessage}
            </p>
          )}

          <button
            type="button"
            onClick={handleSeedDemo}
            disabled={seeding}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-100 active:scale-[0.99] disabled:opacity-60"
          >
            {seeding ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Database className="h-4 w-4" aria-hidden="true" />
            )}
            Carregar dados de exemplo (3 meses)
          </button>
        </section>
      )}

      {/* Account section */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">
            {user.displayName}
          </p>
          <p className="truncate text-xs text-slate-500">{user.email}</p>
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Sair
        </button>
      </section>
    </div>
  );
}
