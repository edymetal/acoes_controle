import { Component, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="state-screen">
      <section className="state-screen__card state-screen__card--error" role="alert">
        <AlertTriangle size={34} aria-hidden="true" />
        <h1>Não foi possível apresentar todas as informações</h1>
        <p>Ocorreu uma falha ao carregar ou processar o painel. As informações de compra e venda não puderam ser confirmadas; isso não significa ausência de oportunidades.</p>
        <p>Recarregue o aplicativo e sincronize a planilha novamente. Se a falha persistir, solicite a verificação do problema.</p>
        <button type="button" onClick={() => window.location.reload()}><RotateCcw size={17} /> Recarregar aplicativo</button>
      </section>
    </main>;
  }
}
