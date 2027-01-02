"use client";

import React, { useState } from "react";
import { Loader2, Users } from "lucide-react";
import { useApp } from "@/context/AppContext";

function formatMemberCount(count: number): string {
  return count === 1 ? "1 membro" : `${count} membros`;
}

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

  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle"
  );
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

  const handleCopyCode = async () => {
    try {
      // Absent on insecure origins and some in-app browsers; that also throws.
      await navigator.clipboard.writeText(household.inviteCode);
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 2000);
    } catch {
      setCopyState("failed");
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
    <div className="space-y-5">
      <section className="card p-5">
        <div className="flex items-center gap-3">
          <span className="tile bg-amber-400" aria-hidden="true">
            <Users className="h-5.5 w-5.5" />
          </span>
          <div className="min-w-0">
            <h2 className="title-md truncate">{household.name}</h2>
            <p className="meta">
              {formatMemberCount(household.memberIds.length)}
            </p>
          </div>
        </div>

        <div className="mt-4 rounded-2xl bg-slate-100 p-4">
          <p className="label">Código de convite</p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span
              data-testid="household-invite-code"
              className="title-xl tracking-[0.06em] select-all"
            >
              {household.inviteCode}
            </span>
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              className="btn btn-primary shrink-0"
            >
              {copyState === "copied" ? "Copiado" : "Copiar código"}
            </button>
          </div>
          {copyState === "failed" && (
            <p role="alert" className="note note-error mt-2">
              Não deu para copiar. Toque no código e copie pelo menu do celular.
            </p>
          )}
          <p className="meta mt-2">
            Quem entrar com este código vê e edita as mesmas listas e o mesmo
            histórico de preços.
          </p>
        </div>
      </section>

      {userHouseholds.length > 1 && (
        <section aria-label="Meus grupos" className="card p-5">
          <h2 className="title-md mb-2">Meus grupos</h2>

          {switchError && (
            <p role="alert" className="note note-error mb-2">
              {switchError}
            </p>
          )}
          {switchSuccess && (
            <p role="status" className="mb-2 font-semibold text-emerald-700">
              {switchSuccess}
            </p>
          )}

          <ul className="ruled">
            {userHouseholds.map((item) => (
              <li
                key={item.id}
                className="flex min-h-16 items-center justify-between gap-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold">{item.name}</p>
                  <p className="meta">
                    {formatMemberCount(item.memberIds.length)}
                  </p>
                </div>
                {item.id === household.id ? (
                  <span className="shrink-0 font-semibold text-slate-500">
                    Em uso
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(switchingId)}
                    onClick={() => void handleSelectHousehold(item.id)}
                    aria-label={`Trocar para ${item.name}`}
                    className="btn btn-outline shrink-0"
                  >
                    {switchingId === item.id && (
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    )}
                    Trocar
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card p-5">
        <h2 className="title-md">Entrar em outro grupo</h2>
        <form onSubmit={handleJoinSubmit} className="mt-3 space-y-3">
          <div>
            <label htmlFor="invite-code-input" className="label">
              Código que você recebeu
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
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              className="field"
            />
          </div>

          {joinError && (
            <p role="alert" className="note note-error">
              {joinError}
            </p>
          )}
          {joinSuccess && (
            <p role="status" className="font-semibold text-emerald-700">
              {joinSuccess}
            </p>
          )}

          <button
            type="submit"
            disabled={joining}
            className="btn btn-outline w-full"
          >
            {joining && (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            )}
            Entrar no grupo
          </button>
        </form>
      </section>

      {isDemoMode && typeof repository.seedDemoData === "function" && (
        <section className="card p-5">
          <h2 className="title-md">Dados de exemplo</h2>
          <p className="meta mt-1">
            Três meses de compras inventadas, para ver como ficam os gráficos.
          </p>
          {seedMessage && (
            <p role="status" className="mt-2 font-semibold">
              {seedMessage}
            </p>
          )}
          <button
            type="button"
            onClick={() => void handleSeedDemo()}
            disabled={seeding}
            className="btn btn-outline mt-3 w-full"
          >
            {seeding && (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            )}
            Carregar dados de exemplo (3 meses)
          </button>
        </section>
      )}

      <section
        aria-label="Conta"
        className="card flex items-center justify-between gap-3 p-4 pl-5"
      >
        <div className="min-w-0">
          <p className="truncate font-semibold">{user.displayName}</p>
          {/* The local user's address is an internal placeholder. */}
          {!isDemoMode && <p className="meta truncate">{user.email}</p>}
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="btn btn-text shrink-0"
        >
          Sair
        </button>
      </section>
    </div>
  );
}
