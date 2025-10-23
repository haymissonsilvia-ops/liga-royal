// Site-Competicao-Jogos-Completo-Fix.jsx
// Correção para o erro "Service firestore is not available".
// Agora a integração com Firebase é opcional e feita via import dinâmico (lazy). Se o Firestore
// não puder ser inicializado no ambiente (ex: sandbox), o app cai para um fallback
// usando localStorage e eventos "storage" para sincronização entre abas.

import React, { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { motion } from "framer-motion";

// -----------------------------
// CONFIGURAÇÃO (substitua se desejar usar Firebase real)
// -----------------------------
const useFirebase = false; // <-- troque para `true` se você já configurou o Firebase e quer usar online
const firebaseConfig = {
  apiKey: "SUA_API_KEY",
  authDomain: "SEU_DOMINIO.firebaseapp.com",
  projectId: "SEU_PROJETO_ID",
  storageBucket: "SEU_BUCKET.appspot.com",
  messagingSenderId: "SENDER_ID",
  appId: "SEU_APP_ID",
};

// -----------------------------
// UTIL: helpers de fallback (localStorage)
// -----------------------------
function readScoresFromLocalStorage() {
  try {
    return JSON.parse(localStorage.getItem("lg_scores") || "{}");
  } catch (e) {
    console.error("Erro ao ler localStorage:", e);
    return {};
  }
}

function writeScoresToLocalStorage(scores) {
  try {
    localStorage.setItem("lg_scores", JSON.stringify(scores));
    // força evento de storage em mesma aba para unificar comportamento
    window.dispatchEvent(new StorageEvent("storage", { key: "lg_scores", newValue: JSON.stringify(scores) }));
  } catch (e) {
    console.error("Erro ao gravar localStorage:", e);
  }
}

export default function GameCompetitionSite() {
  const [user, setUser] = useState(null);
  const [username, setUsername] = useState("");
  const [players, setPlayers] = useState([]);
  const [matches, setMatches] = useState([]);
  const [scores, setScores] = useState({});
  const [tournamentStarted, setTournamentStarted] = useState(false);
  const firebaseState = useRef({ enabled: false, db: null, initialized: false });

  // Tenta inicializar Firebase dinamicamente se `useFirebase` for true.
  useEffect(() => {
    let unsubFirestore = null;
    let isMounted = true;

    async function initFirebase() {
      if (!useFirebase) {
        // fallback: carrega do localStorage e assina evento storage
        setScores(readScoresFromLocalStorage());
        const onStorage = (e) => {
          if (e.key === "lg_scores") {
            setScores(readScoresFromLocalStorage());
          }
        };
        window.addEventListener("storage", onStorage);
        return () => window.removeEventListener("storage", onStorage);
      }

      try {
        // import dinâmico — evita importar firestore em ambientes que não suportam
        const firebaseAppModule = await import("firebase/app");
        const firestoreModule = await import("firebase/firestore");

        // inicializa apenas uma vez
        if (!firebaseState.current.initialized) {
          firebaseAppModule.initializeApp(firebaseConfig);
          const db = firestoreModule.getFirestore(firebaseAppModule.getApp());
          firebaseState.current = { enabled: true, db, initialized: true };
        }

        if (!isMounted) return;

        // tenta ler scores usando onSnapshot (realtime)
        const scoresCol = firestoreModule.collection(firebaseState.current.db, "scores");
        unsubFirestore = firestoreModule.onSnapshot(scoresCol, (snapshot) => {
          const data = {};
          snapshot.docs.forEach((d) => {
            // doc id -> score
            data[d.id] = d.data().score || 0;
          });
          setScores(data);
        });
      } catch (err) {
        // se houver qualquer erro (import/serviço indisponível) cai para fallback
        console.warn("Firebase não pôde ser inicializado — usando fallback localStorage.", err);
        setScores(readScoresFromLocalStorage());
        const onStorage = (e) => {
          if (e.key === "lg_scores") setScores(readScoresFromLocalStorage());
        };
        window.addEventListener("storage", onStorage);
        // garante cleanup de listener se foi registrado
        unsubFirestore = () => window.removeEventListener("storage", onStorage);
      }
    }

    const cleanupPromise = initFirebase();

    return () => {
      isMounted = false;
      if (unsubFirestore) {
        try { unsubFirestore(); } catch (e) { /* ignore */ }
      }
      // cleanup do init se retornou função de remoção
      if (cleanupPromise && typeof cleanupPromise === "function") cleanupPromise();
    };
  }, []);

  // Salva scores automaticamente no fallback/localStorage quando scores mudarem
  useEffect(() => {
    if (!firebaseState.current.enabled) {
      writeScoresToLocalStorage(scores);
    }
  }, [scores]);

  // -----------------------------
  // Funções de app (login, gerar chaveamento, etc.)
  // -----------------------------
  async function saveScoreToDB(playerId, score) {
    if (firebaseState.current.enabled && firebaseState.current.db) {
      try {
        const firestoreModule = await import("firebase/firestore");
        await firestoreModule.setDoc(firestoreModule.doc(firebaseState.current.db, "scores", playerId.toString()), { score }, { merge: true });
        return;
      } catch (e) {
        console.error("Erro ao salvar pontuação no Firestore — fallback para localStorage:", e);
      }
    }
    // fallback
    const newScores = { ...readScoresFromLocalStorage(), [playerId]: score };
    writeScoresToLocalStorage(newScores);
  }

  async function handleLogin() {
    if (!username.trim()) return;
    setUser(username.trim());
    if (!players.some((p) => p.name === username.trim())) {
      const newPlayer = { id: Date.now(), name: username.trim() };
      setPlayers((prev) => [...prev, newPlayer]);
      if (firebaseState.current.enabled && firebaseState.current.db) {
        try {
          const firestoreModule = await import("firebase/firestore");
          await firestoreModule.setDoc(firestoreModule.doc(firebaseState.current.db, "players", newPlayer.id.toString()), newPlayer);
        } catch (e) {
          console.warn("Não foi possível salvar jogador no Firestore; salvando localmente.", e);
          // fallback local
          localStorage.setItem(`lg_player_${newPlayer.id}`, JSON.stringify(newPlayer));
        }
      } else {
        localStorage.setItem(`lg_player_${newPlayer.id}`, JSON.stringify(newPlayer));
      }
    }
    setUsername("");
  }

  function startTournament() {
    if (players.length < 2) {
      alert("Adicione pelo menos dois jogadores para iniciar o torneio.");
      return;
    }
    setTournamentStarted(true);
    generateBracket(players);
  }

  function generateBracket(playerList) {
    const shuffled = [...playerList].sort(() => Math.random() - 0.5);
    const newMatches = [];
    for (let i = 0; i < shuffled.length; i += 2) {
      newMatches.push({ id: Date.now() + i, p1: shuffled[i], p2: shuffled[i + 1] || null, winner: null });
    }
    setMatches(newMatches);
  }

  async function setWinner(matchId, winnerId) {
    const updated = matches.map((m) => (m.id === matchId ? { ...m, winner: winnerId } : m));
    setMatches(updated);

    const newScores = { ...scores };
    newScores[winnerId] = (newScores[winnerId] || 0) + 1;
    setScores(newScores);
    await saveScoreToDB(winnerId, newScores[winnerId]);
  }

  function nextRound() {
    const winners = matches.filter((m) => m.winner).map((m) => players.find((p) => p.id === m.winner));
    if (winners.length < 2) {
      alert(`🏆 Campeão: ${winners[0]?.name || "Ninguém ainda"}`);
      setTournamentStarted(false);
      return;
    }
    generateBracket(winners);
  }

  function resetTournament() {
    setMatches([]);
    setTournamentStarted(false);
  }

  const ranking = Object.entries(scores)
    .sort((a, b) => b[1] - a[1])
    .map(([id, score]) => {
      const player = players.find((p) => p.id.toString() === id);
      return { name: player?.name || "Jogador", score };
    });

  return (
    <div className="min-h-screen bg-gradient-to-b from-indigo-50 to-white text-slate-800">
      <header className="p-6 bg-indigo-600 text-white text-center font-bold text-2xl shadow">
        🏆 Liga Gamer — Sistema Completo de Torneios e Ranking (Fix)
      </header>

      <main className="max-w-6xl mx-auto p-6">
        {!user ? (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-center">
            <h2 className="text-2xl font-bold mb-4">Entrar no sistema</h2>
            <div className="flex justify-center gap-3">
              <Input placeholder="Nome de jogador" value={username} onChange={(e) => setUsername(e.target.value)} />
              <Button onClick={handleLogin}>Entrar</Button>
            </div>
            <div className="mt-6 text-sm text-slate-500">Observação: Firebase é opcional — ative `useFirebase` se desejar usar Firestore.</div>
          </motion.div>
        ) : (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xl font-semibold">Bem-vindo, {user}</h2>
              <Button variant="outline" onClick={() => setUser(null)}>
                Sair
              </Button>
            </div>

            {!tournamentStarted ? (
              <section className="space-y-6">
                <h3 className="text-2xl font-bold">Jogadores</h3>
                <div className="grid md:grid-cols-3 gap-3">
                  {players.map((p) => (
                    <Card key={p.id}>
                      <CardContent>{p.name}</CardContent>
                    </Card>
                  ))}
                </div>
                <div className="flex justify-center mt-6">
                  <Button onClick={startTournament}>Iniciar Torneio</Button>
                </div>
              </section>
            ) : (
              <section>
                <h3 className="text-2xl font-bold mb-4">Chaveamento</h3>
                <div className="grid md:grid-cols-2 gap-4">
                  {matches.map((m) => (
                    <Card key={m.id}>
                      <CardContent>
                        <div className="font-semibold mb-2">Partida</div>
                        <div className="flex flex-col gap-2">
                          <Button variant={m.winner === m.p1?.id ? "default" : "outline"} onClick={() => setWinner(m.id, m.p1?.id)}>
                            {m.p1?.name}
                          </Button>
                          {m.p2 ? (
                            <Button variant={m.winner === m.p2?.id ? "default" : "outline"} onClick={() => setWinner(m.id, m.p2?.id)}>
                              {m.p2?.name}
                            </Button>
                          ) : (
                            <span className="text-sm text-slate-500">Sem oponente</span>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
                <div className="flex justify-center mt-8 gap-3">
                  <Button onClick={nextRound}>Próxima Fase</Button>
                  <Button variant="outline" onClick={resetTournament}>Reiniciar</Button>
                </div>
              </section>
            )}

            <section className="mt-12">
              <h3 className="text-2xl font-bold mb-4">Ranking Global</h3>
              <div className="border rounded-md">
                <table className="w-full text-left">
                  <thead className="bg-indigo-100">
                    <tr>
                      <th className="p-2">Posição</th>
                      <th className="p-2">Jogador</th>
                      <th className="p-2">Vitórias</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ranking.length === 0 ? (
                      <tr>
                        <td colSpan="3" className="p-3 text-center">
                          Nenhum dado disponível
                        </td>
                      </tr>
                    ) : (
                      ranking.map((r, i) => (
                        <tr key={i} className="border-t">
                          <td className="p-2">#{i + 1}</td>
                          <td className="p-2">{r.name}</td>
                          <td className="p-2 font-semibold">{r.score}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </motion.div>
        )}
      </main>

      <footer className="mt-12 text-center text-slate-500 py-6 border-t">
        © {new Date().getFullYear()} Liga Gamer — Ranking online e torneios em tempo real.
      </footer>
    </div>
  );
}
