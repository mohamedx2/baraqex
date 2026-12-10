import { useContext } from 'baraqex';
import { Theme } from './Theme';

function Nav() {
  const { appName, accent } = useContext(Theme);
  return (
    <header className="nav" style={{ borderColor: accent }}>
      <a className="brand" href="/">{appName}</a>
      <nav>
        <a href="/">Tasks</a>
        <a href="/blog/hello-baraqex">Blog</a>
        <a href="/about">About</a>
      </nav>
    </header>
  );
}

export function Layout({ children }: { children?: any }) {
  return (
    <Theme.Provider value={{ appName: 'Baraqex Tasks', accent: '#4f46e5' }}>
      <Nav />
      <main className="container">{children}</main>
      <footer className="footer">Built with Baraqex</footer>
    </Theme.Provider>
  );
}
