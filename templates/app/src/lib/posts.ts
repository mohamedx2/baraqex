export interface Post {
  slug: string;
  title: string;
  body: string;
}

export const posts: Post[] = [
  { slug: 'hello-baraqex', title: 'Hello, Baraqex', body: 'Server-rendered pages, API routes and static export in one framework.' },
  { slug: 'static-export', title: 'Static export', body: 'Run `npm run export` to write every page to plain HTML in ./out.' },
];
