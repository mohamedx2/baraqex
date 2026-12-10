import { Layout } from '../components/Layout';

export async function getStaticProps() {
  return { props: { builtAt: new Date().toISOString() } };
}

export default function About({ builtAt }: { builtAt: string }) {
  return (
    <Layout>
      <h1>About</h1>
      <p>This app shows server-side rendering, API routes, hydration, static export and Docker deployment with Baraqex.</p>
      <p className="muted">Rendered at {builtAt}</p>
    </Layout>
  );
}

About.title = 'About · Baraqex Tasks';
