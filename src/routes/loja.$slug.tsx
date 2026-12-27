import { Link, createFileRoute, notFound, useRouter, type ErrorComponentProps } from "@tanstack/react-router";

import { Storefront } from "@/components/storefront/Storefront";
import { getPublicMenu } from "@/lib/public.functions";

export const Route = createFileRoute("/loja/$slug")({
  loader: async ({ params }) => {
    const { menu, failed } = await getPublicMenu({ data: { slug: params.slug } });
    if (failed) throw new Error("Cardápio indisponível");
    if (!menu) throw notFound();
    return menu;
  },
  head: ({ loaderData }) => {
    if (!loaderData) {
      return { meta: [{ title: "Cardápio | VitrineHub" }, { name: "robots", content: "noindex" }] };
    }
    const { store } = loaderData;
    const title = `${store.name} | Cardápio`;
    const description = `Cardápio de ${store.name}${store.city ? ` em ${store.city}` : ""}: veja os produtos e preços${loaderData.cart ? " e faça o seu pedido" : ""}.`;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { name: "theme-color", content: store.color },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
      ],
    };
  },
  component: StorePage,
  notFoundComponent: StoreNotFound,
  errorComponent: StoreError,
});

function StorePage() {
  return <Storefront menu={Route.useLoaderData()} />;
}

function Message({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted px-4 font-sans">
      <div className="max-w-md text-center">
        <h1 className="m-0 text-2xl font-extrabold text-foreground">{title}</h1>
        <p className="mt-2 mb-0 text-sm text-muted-foreground">{text}</p>
        {children}
      </div>
    </main>
  );
}

function StoreNotFound() {
  const { slug } = Route.useParams();
  return (
    <Message title="Cardápio não encontrado" text={`Não existe loja no endereço /loja/${slug}. Confira o link recebido.`}>
      <Link to="/auth" className="mt-5 inline-block text-sm font-semibold text-foreground underline">
        Sou lojista: entrar no painel
      </Link>
    </Message>
  );
}

function StoreError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <Message title="Não foi possível abrir o cardápio" text="Tente de novo em alguns instantes.">
      <button
        type="button"
        onClick={() => {
          void router.invalidate();
          reset();
        }}
        className="mt-5 cursor-pointer rounded-lg border-0 bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground"
      >
        Tentar de novo
      </button>
    </Message>
  );
}
