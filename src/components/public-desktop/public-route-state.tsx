import "./public-desktop.css";

export function PublicRouteLoading() {
  return (
    <div data-public-desktop role="status" className="mx-auto w-full max-w-lg rounded-3xl border border-border bg-card p-8 text-foreground">
      <p>Carregando…</p>
      <div aria-hidden="true" className="mt-6 space-y-3 motion-safe:animate-pulse">
        <div className="h-4 w-2/3 rounded-full bg-secondary" />
        <div className="h-4 rounded-full bg-secondary" />
      </div>
    </div>
  );
}

export function PublicRouteError({ reset }: { reset: () => void }) {
  return (
    <div data-public-desktop role="alert" className="mx-auto w-full max-w-lg space-y-4 rounded-3xl border border-border bg-card p-8 text-foreground">
      <h2 className="text-2xl font-bold">Não foi possível carregar esta página</h2>
      <button type="button" className="btn btn--primary" onClick={reset}>Tentar novamente</button>
    </div>
  );
}

export function UnavailableLink({ item }: { item: "galeria" | "proposta" }) {
  return (
    <main data-public-desktop className="mx-auto my-12 max-w-xl space-y-3 rounded-3xl border border-border bg-card p-8 text-foreground">
      <h1 className="text-3xl font-bold">{item === "galeria" ? "Galeria indisponível" : "Proposta indisponível"}</h1>
      <p>Confira se o endereço está completo ou peça um novo link ao estúdio.</p>
    </main>
  );
}
