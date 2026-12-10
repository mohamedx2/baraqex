import { Layout } from '../../components/Layout';
import { posts, type Post } from '../../lib/posts';

export async function getStaticPaths() {
  return { paths: posts.map(p => ({ params: { slug: p.slug } })) };
}

export async function getStaticProps({ params }: { params: { slug: string } }) {
  const post = posts.find(p => p.slug === params.slug);
  if (!post) return { notFound: true };
  return { props: { post } };
}

export default function BlogPost({ post }: { post: Post }) {
  return (
    <Layout>
      <article>
        <h1>{post.title}</h1>
        <p>{post.body}</p>
      </article>
      <p>More: {posts.filter(p => p.slug !== post.slug).map(p => <a href={`/blog/${p.slug}`}>{p.title}</a>)}</p>
    </Layout>
  );
}

BlogPost.getTitle = ({ post }: { post: Post }) => `${post.title} · Blog`;
