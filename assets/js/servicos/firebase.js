/* Inicialização única do Firebase — todos os serviços importam daqui. */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { initializeAuth, browserSessionPersistence } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { configuracaoFirebase } from './firebase-config.js';

const aplicativo = initializeApp(configuracaoFirebase);

// Sessão por aba: cada aba pode ficar logada numa loja diferente ao mesmo tempo.
export const auth = initializeAuth(aplicativo, { persistence: browserSessionPersistence });
export const banco = getFirestore(aplicativo);
