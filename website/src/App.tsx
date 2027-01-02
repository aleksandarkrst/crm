import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ScrollManager, SiteLayout } from './components/Layout';
import { LangProvider } from './lang';
// The blog is hidden for now (CD-601): /blog and its posts answer 404 until these come back.
// import { Article, Blog } from './pages/Blog';
import { Demo } from './pages/Demo';
import { Home } from './pages/Home';
import { NotFound } from './pages/NotFound';

/** The pages of one language; mounted at / for English and at /sr for Serbian. */
function pages() {
  return [
    <Route key="home" index element={<Home />} />,
    <Route key="demo" path="demo" element={<Demo />} />,
    // Hidden for now (CD-601):
    // <Route key="blog" path="blog" element={<Blog />} />,
    // <Route key="article" path="blog/:id" element={<Article />} />,
    <Route key="404" path="*" element={<NotFound />} />,
  ];
}

/** The site without its router: the browser wraps it in BrowserRouter, the prerender in StaticRouter. */
export function SiteRoutes() {
  return (
    <LangProvider>
      <ScrollManager />
      <Routes>
        <Route element={<SiteLayout />}>
          <Route path="sr">{pages()}</Route>
          {pages()}
        </Route>
      </Routes>
    </LangProvider>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <SiteRoutes />
    </BrowserRouter>
  );
}
