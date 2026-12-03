/**
 * The app's entry. A wake can start the process with no screen, when expo-router never loads the root layout, so the
 * wake handler is in place as the bundle loads, and the gather it runs loads only when one comes.
 */
import './state/wakeHandler';
import 'expo-router/entry';
