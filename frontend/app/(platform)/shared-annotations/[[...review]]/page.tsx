import { notFound } from 'next/navigation';
import AuthGuard from '@/components/platform/AuthGuard';
import SharedAnnotations from '@/components/platform/SharedAnnotations';

export default async function SharedAnnotationsPage({ params }: { params: Promise<{ review?: string[] }> }) {
  const { review } = await params;
  if (review && (review.length !== 1 || !/^[0-9a-f-]{36}$/i.test(review[0]))) notFound();
  return <AuthGuard><SharedAnnotations reviewId={review?.[0]} /></AuthGuard>;
}
