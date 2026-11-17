import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';

// One Socket.IO connection for the whole app, shared through React context
// so any component can listen for events without opening its own.
export const SocketContext = createContext(null);

export function useSocket() {
  return useContext(SocketContext);
}

// Opens the connection while the logged-in part of the app is on screen
// and closes it on logout. It's made inside an effect (not at import time)
// so StrictMode's mount, unmount, mount check in development cleans up
// properly instead of leaving a second connection open.
//
// No URL means "this same site". In development the Vite proxy forwards
// /socket.io to the server, so the login cookie goes along with it.
export function useSocketConnection() {
  const [socket, setSocket] = useState(null);

  useEffect(() => {
    const s = io();
    setSocket(s);
    return () => s.disconnect();
  }, []);

  return socket;
}

// Listens for one server event while the component is on screen.
// The handler is kept in a ref so passing a new function every render
// doesn't remove and re-add the listener each time.
export function useSocketEvent(event, handler) {
  const socket = useSocket();
  const handlerRef = useRef(handler);

  useEffect(() => {
    handlerRef.current = handler;
  });

  useEffect(() => {
    if (!socket) return undefined;
    const listener = (...args) => handlerRef.current(...args);
    socket.on(event, listener);
    return () => socket.off(event, listener);
  }, [socket, event]);
}

// True after the connection drops, false again once it's back. Starts
// false so the brief "connecting" moment at page load doesn't flash a
// warning at people.
export function useConnectionLost() {
  const [lost, setLost] = useState(false);
  useSocketEvent('disconnect', () => setLost(true));
  useSocketEvent('connect', () => setLost(false));
  return lost;
}

// Runs the handler after the connection comes back from a drop (FR-MSG-09).
// 'reconnect' lives on socket.io (the manager), not on the socket itself.
export function useReconnect(handler) {
  const socket = useSocket();
  const handlerRef = useRef(handler);

  useEffect(() => {
    handlerRef.current = handler;
  });

  useEffect(() => {
    if (!socket) return undefined;
    const listener = () => handlerRef.current();
    socket.io.on('reconnect', listener);
    return () => socket.io.off('reconnect', listener);
  }, [socket]);
}
