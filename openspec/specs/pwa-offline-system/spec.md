# pwa-offline-system Specification

## Purpose

Provides Progressive Web App (PWA) capabilities including offline detection, service worker lifecycle management, caching strategies, install prompts, and manifest configuration. Caches each production build's static assets so repeat visits skip downloading them, keeps open tabs of an older build working across a deploy, and lets the app be installed as a standalone app on user devices.
## Requirements
### Requirement: Offline Indicator UI

The system SHALL display persistent toast notifications for offline/online status transitions.

#### Scenario: Offline notification

- **WHEN** browser goes offline
- **THEN** warning toast displays "No internet connection"
- **AND** toast has duration of 0 (persistent)
- **AND** toast remains visible until connection restored

#### Scenario: Online notification

- **WHEN** browser comes back online
- **THEN** success toast displays "Back online"
- **AND** toast auto-dismisses after default duration (3 seconds)
- **AND** offline warning toast is automatically dismissed

#### Scenario: Offline cold start

- **WHEN** useOfflineIndicator mounts while `navigator.onLine` is false
- **THEN** the persistent "No internet connection" warning displays without waiting for an offline event
- **AND** a later reconnect dismisses it and displays "Back online"

#### Scenario: Online mount and duplicate events

- **WHEN** useOfflineIndicator mounts while online, or an online event arrives with no offline warning showing
- **THEN** no "Back online" toast displays
- **AND** repeated offline events keep a single warning, and repeated online events announce recovery once
- **AND** other toasts are left in place

#### Scenario: Event listener cleanup

- **WHEN** component using useOfflineIndicator unmounts
- **THEN** online and offline event listeners are removed
- **AND** an offline warning it is showing is dismissed, so a React strict-mode remount leaves one warning
- **AND** no memory leaks occur

### Requirement: Service Worker Registration

The system SHALL register and manage service worker lifecycle.

#### Scenario: Service worker support detection

- **WHEN** application loads
- **THEN** system checks if 'serviceWorker' in navigator
- **AND** isSupported flag reflects browser capability
- **AND** registration is skipped if not supported

#### Scenario: Initial registration

- **WHEN** service worker is supported
- **THEN** system registers `/service-worker.js?build=<encoded Next build id>` when the page has a non-empty string build id
- **AND** registers `/service-worker.js` without a query when it has none
- **AND** isInstalled state updates to true on success
- **AND** registration object is stored in state
- **AND** errors are logged if registration fails

#### Scenario: Service worker activation

- **WHEN** service worker becomes active
- **THEN** navigator.serviceWorker.controller is set
- **AND** isActivated state updates to true
- **AND** service worker begins intercepting fetch requests

### Requirement: Service Worker Lifecycle Management

The system SHALL handle service worker state transitions and updates.
A page running an older build SHALL reload at most once when an existing
worker controller is replaced, and SHALL NOT reload automatically while campaign persistence is
dirty. It SHALL wait at most 10 seconds for the existing ordinary save to clear
dirty. A save error, conflict, timeout or unmount SHALL cancel that automatic
reload and remove its subscription and timer without clearing pending edits.

#### Scenario: Update detection

- **WHEN** a new service worker version is available
- **THEN** updatefound fires on the registration
- **AND** the system listens for statechange on registration.installing

#### Scenario: Waiting state

- **WHEN** a new worker reaches installed state while an existing controller is present
- **THEN** isWaiting becomes true

#### Scenario: Skip waiting

- **WHEN** skipWaiting is called and registration.waiting exists
- **THEN** the page posts SKIP_WAITING to the waiting worker
- **AND** the worker requests activation through self.skipWaiting

#### Scenario: Automatic activation from a current-build page

- **WHEN** a waiting worker's script URL equals the URL this page registers for its own build
- **THEN** the page posts SKIP_WAITING once the page has loaded and no resource request has finished for one second
- **AND** the page posts SKIP_WAITING immediately when PerformanceObserver is unavailable
- **AND** a page still running an older build leaves the update waiting until it reloads or calls skipWaiting()
- **AND** no message is posted after the hook unmounts

#### Scenario: Page reports its loaded build

- **WHEN** registration resolves, the controller changes, or the controller posts REPORT_BUILD
- **THEN** the page posts `{ type: 'BUILD_READY', build }` with its Next build id to its controller, if it has one

#### Scenario: Controller change reports the loaded build

- **WHEN** an existing controller is replaced
- **THEN** the page reports its loaded build to the new controller with a BUILD_READY message
- **AND** a page whose registered script URL equals the new controller's script URL stays open without reloading

#### Scenario: Clean controller replacement

- **WHEN** an existing controller is replaced while campaign persistence is clean
- **AND** the page registered a different script URL from the new controller's
- **THEN** the page reloads once under the new controller

#### Scenario: First installation claims the page

- **WHEN** no controller existed before the first controller change
- **THEN** the page does not reload

#### Scenario: Pending ordinary save succeeds

- **GIVEN** an existing controller is replaced while a campaign is dirty
- **WHEN** the ordinary save acknowledges all pending edits within 10 seconds
- **THEN** the page reloads once after dirty becomes false
- **AND** an acknowledgement that leaves newer edits dirty does not reload

#### Scenario: Pending save cannot complete safely

- **GIVEN** an update reload is waiting for a dirty campaign
- **WHEN** a save errors, conflicts, or remains pending for 10 seconds
- **THEN** the automatic reload is cancelled and the document stays open
- **AND** pending edits remain available through the existing persistence UI
- **AND** a later acknowledgement does not restart that cancelled reload

#### Scenario: Waiting page unmounts

- **WHEN** the hook unmounts during a pending update reload
- **THEN** its subscription and timeout are removed and no reload follows

### Requirement: Caching Strategies

The service worker SHALL implement multiple caching strategies based on resource type.

#### Scenario: Cache-first for static assets

- **WHEN** request is for image or font
- **OR** request URL starts with /icons/ or /images/
- **THEN** service worker checks cache first
- **AND** returns cached response if available
- **AND** fetches from network if cache miss
- **AND** caches successful network response

#### Scenario: Network-only HTML and page data

- **WHEN** request destination is 'document'
- **OR** request mode is 'navigate'
- **OR** the pathname starts with `/_next/data/` or ends with `.html`
- **THEN** service worker fetches the request from the network with `cache: 'no-store'`
- **AND** it does not read or write a service-worker cache for that request
- **AND** network failure propagates; there is no offline document fallback, because cached HTML can reference chunks of a retired build

#### Scenario: Network-only API reads

- **WHEN** a same-origin GET request has a pathname starting with `/api/`
- **THEN** service worker does not intercept it, so the browser sends it to the network
- **AND** it does not read or write a service-worker cache for that request
- **AND** network failure propagates; API responses are user data (campaigns, units, sessions) and the app keeps its own local copies, so no API body is stored in Cache Storage or replayed offline
- **AND** an API body stored by an earlier worker is never served; its per-build runtime cache is deleted with the other old caches when the build id changes

#### Scenario: Build-scoped cache-first for Next assets

- **WHEN** a same-origin GET request has a pathname under `/_next/static/` ending in `.js` or `.css`
- **AND** the worker has a usable build id
- **THEN** service worker serves it from CACHE_NAME when present
- **AND** otherwise fetches it from the network and returns the response without waiting for the cache write
- **AND** stores a successful response in CACHE_NAME
- **AND** a page that was open when this worker activated, until it reports this build, is served from an older build's cache first when that cache has the URL
- **AND** a page that has not reported this build falls back to an older build's cache when the network fails or returns an error
- **AND** reusing another build's entry is safe because production asset URLs are content-addressed: the same URL carries the same bytes
- **AND** a page that reported this build is never served from another build's cache

#### Scenario: Stale-while-revalidate for JS/CSS

- **WHEN** request destination is 'script' or 'style'
- **AND** the request is not a Next asset under `/_next/static/` (see the build-scoped and development-asset scenarios)
- **THEN** service worker returns cached version immediately
- **AND** fetches fresh version in background
- **AND** updates cache with fresh response
- **AND** next request gets updated version
- **AND** a failed background fetch leaves an available cached response usable
- **AND** network failure propagates when no cached response is available

#### Scenario: Development-asset network exception

- **WHEN** a same-origin GET request matches any of the following
  - A `.js` or `.css` request under `/_next/static/` while the worker has no usable build id
  - Any request under `/_next/static/development/`
  - A request with pathname `/_next/webpack-hmr`
- **THEN** service worker fetches the request directly from the network with `cache: 'no-store'`
- **AND** it does not read or write a service-worker cache for that request
- **AND** network failure propagates instead of returning stale development bytes
- **AND** existing cache entries and private unit data are not deleted
- **AND** a build id is usable when it is 1 to 128 letters, digits, `_` or `-` and is not `development`, `undefined` or `null`
- **AND** query strings do not change pathname-based classification

#### Scenario: Non-GET request passthrough

- **WHEN** request method is not GET
- **THEN** service worker does not intercept
- **AND** request passes through to network

#### Scenario: Cross-origin request passthrough

- **WHEN** request origin differs from location.origin
- **THEN** service worker does not intercept
- **AND** request passes through to network

### Requirement: Cache Versioning and Cleanup

The service worker SHALL manage cache versions and clean up old caches.

#### Scenario: Static cache on install

- **WHEN** service worker installs
- **THEN** CACHE_NAME cache is opened
- **AND** STATIC_ASSETS array is cached
- **AND** the worker does not call self.skipWaiting(); it waits for a SKIP_WAITING message

#### Scenario: Old cache cleanup after open tabs confirm

- **WHEN** service worker activates
- **THEN** self.clients.claim() takes control of pages
- **AND** pages open at activation are marked as retiring
- **AND** with a usable build id, the worker posts REPORT_BUILD to every open page and finishes activating without waiting for answers
- **AND** with no open page, or without a usable build id, it deletes old caches during activation
- **AND** caches starting with `mekstation-` other than CACHE_NAME and RUNTIME_CACHE are deleted only when no live page has reported a different build
- **AND** whenever a page reports the worker's own build, the worker posts REPORT_BUILD to each page that has not reported, waits until all of them answer or two seconds pass, and then decides from the pages still open
- **AND** a page that never answers does not keep old caches alive

#### Scenario: Cache name versioning

- **GIVEN** a usable build id B from the worker's `?build=` query
- **THEN** CACHE_NAME is `mekstation-static-B` and RUNTIME_CACHE is `mekstation-runtime-B`
- **AND** without a usable build id both names end in `unversioned`
- **AND** a new build creates new caches; its own cache is filled only from the network

### Requirement: Manual Cache Management

The system SHALL support manual cache updates via message passing.

#### Scenario: Manual URL caching

- **WHEN** cacheUrls() is called with URL array
- **AND** service worker is active
- **THEN** system posts CACHE_URLS message to active worker
- **AND** worker adds URLs to CACHE_NAME cache

#### Scenario: Message handling in worker

- **WHEN** service worker receives CACHE_URLS message
- **THEN** worker opens CACHE_NAME cache
- **AND** calls cache.addAll(event.data.urls)
- **AND** waits for caching to complete

### Requirement: Install Prompt Management

The system SHALL manage PWA install prompt display and user interaction.

#### Scenario: Install prompt deferral

- **WHEN** browser fires 'beforeinstallprompt' event
- **THEN** event.preventDefault() is called
- **AND** event is stored in deferredPrompt state
- **AND** showPrompt is set to true after 3 second delay

#### Scenario: Already installed detection (display-mode)

- **WHEN** window.matchMedia('(display-mode: standalone)').matches
- **THEN** isInstalled is set to true
- **AND** install prompt is not shown

#### Scenario: Already installed detection (Safari)

- **WHEN** navigator.standalone === true
- **THEN** isInstalled is set to true
- **AND** install prompt is not shown

#### Scenario: Install prompt display

- **WHEN** showPrompt is true
- **AND** deferredPrompt exists
- **AND** app is not installed
- **AND** prompt was not recently dismissed
- **THEN** install prompt UI renders at bottom-right
- **AND** prompt slides up with animation
- **AND** displays "Install MekStation" message

#### Scenario: User accepts install

- **WHEN** user clicks "Install" button
- **THEN** deferredPrompt.prompt() is called
- **AND** system waits for deferredPrompt.userChoice
- **AND** outcome is logged (accepted/dismissed)
- **AND** deferredPrompt is cleared
- **AND** showPrompt is set to false

#### Scenario: User dismisses prompt

- **WHEN** user clicks "Not Now" button
- **THEN** showPrompt is set to false
- **AND** dismissal timestamp is stored in localStorage
- **AND** prompt will not show again for 7 days

#### Scenario: Dismissal cooldown

- **WHEN** checking if prompt should display
- **AND** localStorage contains 'pwa-install-prompt-dismissed'
- **AND** dismissal was less than 7 days ago
- **THEN** prompt is not shown
- **AND** wasRecentlyDismissed() returns true

#### Scenario: App installed event

- **WHEN** 'appinstalled' event fires
- **THEN** isInstalled is set to true
- **AND** showPrompt is set to false
- **AND** deferredPrompt is cleared
- **AND** prompt UI is removed

### Requirement: PWA Manifest Configuration

The application SHALL provide a web app manifest with metadata and icons.

#### Scenario: Basic manifest properties

- **WHEN** manifest.json is loaded
- **THEN** name is "MekStation"
- **AND** short_name is "MekStation"
- **AND** description is "BattleTech Mech customization and gameplay tracking"
- **AND** start_url is "/"
- **AND** display is "standalone"

#### Scenario: Theme and appearance

- **WHEN** manifest is loaded
- **THEN** background_color is "#ffffff"
- **AND** theme_color is "#00bfff"
- **AND** orientation is "portrait-primary"

#### Scenario: Icon configuration

- **WHEN** manifest icons are loaded
- **THEN** 192x192 icon is provided
- **AND** 512x512 icon is provided
- **AND** both have purpose "any maskable"
- **AND** both are PNG format

#### Scenario: App shortcuts

- **WHEN** manifest shortcuts are loaded
- **THEN** "Customize Mech" shortcut points to /customizer
- **AND** "Gameplay Sheet" shortcut points to /gameplay
- **AND** each shortcut has name, short_name, description, and icon

#### Scenario: App categorization

- **WHEN** manifest categories are loaded
- **THEN** categories include "games" and "entertainment"

### Requirement: API Writes Bypass Worker Fetch Dispatch

The service worker SHALL register static network routing during installation,
when `event.addRoutes` is supported, for PUT, POST, PATCH and DELETE requests
matching `/api/*`. API GET requests are not intercepted (see Network-only API
reads). Browsers without this API SHALL retain their existing behavior.

#### Scenario: Supported browser installs a worker

- **WHEN** the install event provides `addRoutes`
- **THEN** exactly those four API write methods use the network source
- **AND** the existing static assets are cached and the worker waits for SKIP_WAITING

#### Scenario: Static routing is unavailable

- **WHEN** the install event has no `addRoutes` function
- **THEN** installation completes with the existing asset caching and the worker waits for SKIP_WAITING
- **AND** no static route registration is attempted

#### Scenario: Warm controlled document reloads during debounce

- **GIVEN** a campaign is saved and the service worker controls the page after several reloads
- **WHEN** the user advances one day and reloads before the ordinary save
- **THEN** the server record reaches the advanced date without another edit

#### Scenario: Clean reload has no pending write

- **WHEN** a saved campaign is reloaded with no pending mutations
- **THEN** no campaign PUT is sent

## Non-Goals

The following are explicitly OUT OF SCOPE for this specification:

- **Background sync** - Syncing data when connection is restored
- **Push notifications** - Server-initiated notifications
- **Periodic background sync** - Scheduled background updates
- **Offline data persistence** - IndexedDB or local storage strategies
- **Conflict resolution** - Handling offline data conflicts
- **Service worker update UI** - Prompting users to reload for updates

## Dependencies

- **Toast Notifications** (`toast-notifications`) - For offline/online status display
- **Logger Utility** (`@/utils/logger`) - For service worker error logging
- React 19 hooks (useState, useEffect, useCallback)
- Browser APIs: navigator.onLine, ServiceWorker API, BeforeInstallPromptEvent

## Implementation Notes

### Performance Considerations

- Service worker registration is non-blocking
- Cache lookups are fast (IndexedDB-backed)
- Stale-while-revalidate minimizes perceived latency
- Event listeners are cleaned up on unmount

### Edge Cases

- **Safari iOS**: Uses navigator.standalone instead of display-mode
- **Firefox**: May not support beforeinstallprompt event
- **No-cors mode**: Opaque responses cannot be inspected
- **Cache storage limits**: Browsers may evict caches under storage pressure

### Security Considerations

- Service workers require HTTPS (except localhost)
- No-cors mode prevents reading response bodies
- Cache poisoning mitigated by origin checks

### Browser Compatibility

- Service workers: Chrome 40+, Firefox 44+, Safari 11.1+, Edge 17+
- BeforeInstallPromptEvent: Chrome/Edge only (not Firefox/Safari)
- Display-mode media query: Chrome 42+, Safari 13+

## Examples

### Basic offline detection

```typescript
import { useOfflineStatus } from '@/hooks/useOfflineStatus';

function MyComponent() {
  const { isOnline, isOffline, lastChanged } = useOfflineStatus();

  return (
    <div>
      <p>Status: {isOnline ? 'Online' : 'Offline'}</p>
      {lastChanged && <p>Last changed: {new Date(lastChanged).toLocaleString()}</p>}
    </div>
  );
}
```

### Offline detection with callbacks

```typescript
import { useOfflineStatus } from '@/hooks/useOfflineStatus';

function MyComponent() {
  const { isOnline } = useOfflineStatus({
    onOffline: () => {
      console.log('Connection lost');
      // Pause auto-save, queue changes, etc.
    },
    onOnline: () => {
      console.log('Connection restored');
      // Resume auto-save, sync queued changes, etc.
    },
  });

  return <button disabled={!isOnline}>Save</button>;
}
```

### Offline detection with network verification

```typescript
import { useOfflineStatus } from '@/hooks/useOfflineStatus';

function MyComponent() {
  const { isOnline } = useOfflineStatus({
    performNetworkCheck: true,
    pingUrl: '/api/health',
  });

  return <div>Verified online: {isOnline ? 'Yes' : 'No'}</div>;
}
```

### Offline indicator integration

```typescript
import { useOfflineIndicator } from '@/hooks/useOfflineIndicator';

function App() {
  useOfflineIndicator(); // Automatically shows toasts

  return <div>App content</div>;
}
```

### Service worker management

```typescript
import { useServiceWorker } from '@/hooks/useServiceWorker';

function ServiceWorkerStatus() {
  const { isSupported, isInstalled, isWaiting, skipWaiting, cacheUrls } = useServiceWorker();

  const handleUpdate = () => {
    skipWaiting(); // Activates the waiting worker; an old-build page then reloads
  };

  const handleCacheUrls = () => {
    cacheUrls(['/icons/icon.svg']);
  };

  return (
    <div>
      <p>Supported: {isSupported ? 'Yes' : 'No'}</p>
      <p>Installed: {isInstalled ? 'Yes' : 'No'}</p>
      {isWaiting && <button onClick={handleUpdate}>Update Available</button>}
      <button onClick={handleCacheUrls}>Cache URLs</button>
    </div>
  );
}
```

### Install prompt integration

```tsx
import { InstallPrompt } from '@/components/pwa/InstallPrompt';

function App() {
  return (
    <div>
      <InstallPrompt />
      {/* Rest of app */}
    </div>
  );
}
```

### Service worker caching strategies

The following dispatch runs after the development-asset network exception has returned. Development requests covered by that exception use the network directly.

```javascript
// service-worker.js

// Cache-first for images
if (request.destination === 'image') {
  event.respondWith(cacheFirst(event, request));
}

// Network-only for HTML
if (request.destination === 'document') {
  event.respondWith(fetch(request, { cache: 'no-store' }));
}

// Build-scoped cache-first for Next assets
if (isNextAsset) {
  event.respondWith(cacheFirst(event, request, event.clientId));
}

// Stale-while-revalidate for remaining JS/CSS
if (request.destination === 'script' || request.destination === 'style') {
  event.respondWith(staleWhileRevalidate(request));
}
```

## References

- **Service Worker API**: https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API
- **PWA Manifest**: https://developer.mozilla.org/en-US/docs/Web/Manifest
- **BeforeInstallPromptEvent**: https://developer.mozilla.org/en-US/docs/Web/API/BeforeInstallPromptEvent
- **Caching Strategies**: https://web.dev/offline-cookbook/
- **Related Specs**: `toast-notifications`
