import { lazy, Suspense } from 'react';
import { AboutPage } from './pages/About';
import { Landing } from './pages/Landing';
import { AccessState, LoadingState, useDocumentTitle } from './components/common';
import { useHashRoute } from './lib/router';

const QUESTION_COUNT = 25;
const ProfilePage = lazy(() => import('./pages/Profile').then((module) => ({ default: module.ProfilePage })));
const QuestionPage = lazy(() => import('./pages/Question').then((module) => ({ default: module.QuestionPage })));
const ReviewPage = lazy(() => import('./pages/Review').then((module) => ({ default: module.ReviewPage })));
const ComparePage = lazy(() => import('./pages/Compare').then((module) => ({ default: module.ComparePage })));
const ResultsPage = lazy(() => import('./pages/Results').then((module) => ({ default: module.ResultsPage })));
const ReportPage = lazy(() => import('./pages/Results').then((module) => ({ default: module.ReportPage })));
const MethodologyPage = lazy(() => import('./pages/Results').then((module) => ({ default: module.MethodologyPage })));
const PublicMethodologyPage = lazy(() => import('./pages/Results').then((module) => ({ default: module.PublicMethodologyPage })));

export function App() {
  const route = useHashRoute();
  useDocumentTitle('CyberPulse | Executive Cybersecurity Posture Assessment');
  const lazyFallback = <LoadingState label="Loading CyberPulse…" />;
  switch (route.name) {
    case 'landing':
      return <Landing />;
    case 'profile':
      return <Suspense fallback={lazyFallback}><ProfilePage fresh={Boolean(route.fresh)} /></Suspense>;
    case 'question':
      if (route.index < 1 || route.index > QUESTION_COUNT) return <AccessState kind="notfound" />;
      return <Suspense fallback={lazyFallback}><QuestionPage key={`${route.id}:${route.index}`} id={route.id} index={route.index} /></Suspense>;
    case 'review':
      return <Suspense fallback={lazyFallback}><ReviewPage key={route.id} id={route.id} /></Suspense>;
    case 'compare':
      return <Suspense fallback={lazyFallback}><ComparePage /></Suspense>;
    case 'results':
      return <Suspense fallback={lazyFallback}><ResultsPage key={route.id} id={route.id} /></Suspense>;
    case 'methodology':
      return <Suspense fallback={lazyFallback}><MethodologyPage key={route.id} id={route.id} /></Suspense>;
    case 'methodology-public':
      return <Suspense fallback={lazyFallback}><PublicMethodologyPage /></Suspense>;
    case 'about':
      return <AboutPage />;
    case 'report':
      return <Suspense fallback={lazyFallback}><ReportPage key={route.id} id={route.id} /></Suspense>;
    default:
      return <AccessState kind="notfound" />;
  }
}
