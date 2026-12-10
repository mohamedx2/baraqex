import { Layout } from '../components/Layout';

export default function NotFound() {
  return (
    <Layout>
      <h1>Page not found</h1>
      <p><a href="/">Back to tasks</a></p>
    </Layout>
  );
}

NotFound.title = 'Not found · Baraqex Tasks';
