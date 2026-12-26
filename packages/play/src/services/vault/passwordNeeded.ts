/**
 * Said by the server and by the pages where MekStation is reached over a
 * network, as in a container: it cannot tell the player from a neighbour
 * there, so an identity without a password is not enough.
 */
export const PASSWORD_NEEDED =
  'Other computers can reach this MekStation, so playing and sharing here needs a password. Set one in Settings.';

/** The same, for an identity that is there already and has no password. */
export const ONLY_ITS_OWN_COMPUTER =
  'Other computers can reach this MekStation, so its identity needs a password, and that can only be set or taken off on the computer or in the container it runs in. The file docker-compose.yml says how.';
