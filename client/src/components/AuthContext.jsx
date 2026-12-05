import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../api.js';
import { normalizarUsuario } from '../modulos.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [usuario, setUsuarioBruto] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const setUsuario = useCallback((u) => setUsuarioBruto(normalizarUsuario(u)), []);

  const verificarSessao = useCallback(() => {
    return api.auth.me()
      .then(setUsuario)
      .catch(() => setUsuario(null));
  }, [setUsuario]);

  useEffect(() => {
    verificarSessao().finally(() => setCarregando(false));
  }, [verificarSessao]);

  useEffect(() => {
    function aoExpirar() {
      setUsuario(null);
    }
    window.addEventListener('auth:unauthorized', aoExpirar);
    return () => window.removeEventListener('auth:unauthorized', aoExpirar);
  }, []);

  async function login(usuarioDigitado, senha) {
    const dados = await api.auth.login(usuarioDigitado, senha);
    setUsuario(dados);
  }

  async function logout() {
    await api.auth.logout().catch(() => {});
    setUsuario(null);
  }

  return (
    <AuthContext.Provider value={{ usuario, carregando, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth precisa estar dentro de <AuthProvider>');
  return ctx;
}
