import { router, type Href } from 'expo-router';

// Go back, or somewhere sensible when there's nothing to go back to. In the web app a screen can be
// the first page opened (a payment page sends her straight to it, or the app reopens there),
// and then a plain router.back() does nothing and she's stuck.
export function goBack(fallback: Href = '/') {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
