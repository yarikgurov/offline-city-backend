const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const app = express();
app.use(cors());
app.use(express.json());

const DATA_DIR = path.join(__dirname, 'data');
const eventsData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'events.json'), 'utf-8'));
const cluesData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'clues.json'), 'utf-8'));

const players = {};

const newPlayer = () => ({
  shift: 1,
  trust: 100,
  actions: [],
  foundClues: [],
  completedEvents: [],
  blockedChoices: {} // { eventId: ['A', 'C'] } — заблокированные варианты
});

app.get('/api/state', (req, res) => {
  const { playerId } = req.query;
  if (!playerId || !players[playerId]) {
    return res.json({ ...newPlayer(), playerId: playerId || 'new' });
  }
  res.json({ ...players[playerId], playerId });
});

app.post('/api/action', (req, res) => {
  const { playerId, eventId, choiceId, selectedAnomalies, timelineOrder, selectedMatch, codeCombo, rankOrder } = req.body;
  
  if (!players[playerId]) players[playerId] = newPlayer();
  const player = players[playerId];
  const event = eventsData.events.find(e => e.id === eventId);
  
  if (!event) return res.status(404).json({ error: 'Event not found' });
  if (player.completedEvents.includes(eventId)) return res.status(400).json({ error: 'Event already completed' });

  // Смена 1: drag (выбор правильного фрагмента)
  if (event.type === 'drag') {
    const frag = event.fragments.find(f => f.id === choiceId);
    if (!frag) return res.status(400).json({ error: 'Invalid' });
    player.trust = Math.max(0, Math.min(100, player.trust + (frag.correct ? event.trustCorrect : event.trustWrong)));
    player.actions.push({ shift: player.shift, eventId, timestamp: new Date().toISOString(), description: `${event.title} → ${frag.text}`, correct: frag.correct });
    if (frag.correct) {
      if (event.clue && !player.foundClues.includes(event.clue)) player.foundClues.push(event.clue);
      player.completedEvents.push(eventId); if (player.shift < 10) player.shift++;
      return res.json({ success: true, completed: true, player, foundCluesData: player.foundClues.map(id => cluesData.clues.find(c => c.id === id)).filter(Boolean) });
    }
    return res.json({ success: false, retry: true, message: 'Неверный фрагмент! Попробуйте снова.', player });
  }

  // Смена 2: oddlog (найти лишний лог)
  if (event.type === 'oddlog') {
    const picked = parseInt(choiceId);
    if (picked === event.oddIndex) {
      player.trust = Math.max(0, Math.min(100, player.trust + event.trustCorrect));
      if (event.clue && !player.foundClues.includes(event.clue)) player.foundClues.push(event.clue);
      player.completedEvents.push(eventId); if (player.shift < 10) player.shift++;
      player.actions.push({ shift: player.shift, eventId, timestamp: new Date().toISOString(), description: `${event.title} → верно`, correct: true });
      return res.json({ success: true, completed: true, player, foundCluesData: player.foundClues.map(id => cluesData.clues.find(c => c.id === id)).filter(Boolean) });
    }
    player.trust = Math.max(0, Math.min(100, player.trust + event.trustWrong));
    player.actions.push({ shift: player.shift, eventId, timestamp: new Date().toISOString(), description: `${event.title} → неверно`, correct: false });
    return res.json({ success: false, retry: true, message: 'Это не лишняя запись! Ищите ту, что не связана с PWA.', player });
  }

  // Смена 3 и 9: timeline
  if (event.type === 'timeline') {
    if (!timelineOrder || !Array.isArray(timelineOrder)) return res.status(400).json({ error: 'Нужен порядок' });
    const correct = event.fragments.every((f, i) => f.id === timelineOrder[i]);
    player.trust = Math.max(0, Math.min(100, player.trust + (correct ? event.trustCorrect : event.trustWrong)));
    player.actions.push({ shift: player.shift, eventId, timestamp: new Date().toISOString(), description: `${event.title} → ${correct ? 'верно' : 'неверно'}`, correct });
    if (correct) {
      if (event.clue && !player.foundClues.includes(event.clue)) player.foundClues.push(event.clue);
      player.completedEvents.push(eventId); if (player.shift < 10) player.shift++;
      return res.json({ success: true, completed: true, player, foundCluesData: player.foundClues.map(id => cluesData.clues.find(c => c.id === id)).filter(Boolean) });
    }
    return res.json({ success: false, retry: true, message: 'Неверный порядок!', player });
  }

  // Смена 4: match (сопоставление)
  if (event.type === 'match') {
    if (!selectedMatch) return res.status(400).json({ error: 'Нужен выбор' });
    const correctMatch = event.problems.every(p => {
      const sel = selectedMatch[p.id];
      return sel && sel === p.match;
    });
    player.trust = Math.max(0, Math.min(100, player.trust + (correctMatch ? event.trustCorrect : event.trustWrong)));
    player.actions.push({ shift: player.shift, eventId, timestamp: new Date().toISOString(), description: `${event.title} → ${correctMatch ? 'верно' : 'неверно'}`, correct: correctMatch });
    if (correctMatch) {
      if (event.clue && !player.foundClues.includes(event.clue)) player.foundClues.push(event.clue);
      player.completedEvents.push(eventId); if (player.shift < 10) player.shift++;
      return res.json({ success: true, completed: true, player, foundCluesData: player.foundClues.map(id => cluesData.clues.find(c => c.id === id)).filter(Boolean) });
    }
    return res.json({ success: false, retry: true, message: 'Неверное сопоставление!', player });
  }

  // Смена 5: code (код-замок)
  if (event.type === 'code') {
    if (!codeCombo || !Array.isArray(codeCombo)) return res.status(400).json({ error: 'Нужна комбинация' });
    const correct = JSON.stringify(codeCombo) === JSON.stringify(event.correctCombo);
    player.trust = Math.max(0, Math.min(100, player.trust + (correct ? event.trustCorrect : event.trustWrong)));
    player.actions.push({ shift: player.shift, eventId, timestamp: new Date().toISOString(), description: `${event.title} → ${correct ? 'код верен' : 'код неверен'}`, correct });
    if (correct) {
      if (event.clue && !player.foundClues.includes(event.clue)) player.foundClues.push(event.clue);
      player.completedEvents.push(eventId); if (player.shift < 10) player.shift++;
      return res.json({ success: true, completed: true, player, foundCluesData: player.foundClues.map(id => cluesData.clues.find(c => c.id === id)).filter(Boolean) });
    }
    return res.json({ success: false, retry: true, message: 'Неверная команда! Попробуйте другую комбинацию.', player });
  }

  // Смена 6: rank (ранжирование)
  if (event.type === 'rank') {
    if (!rankOrder || !Array.isArray(rankOrder)) return res.status(400).json({ error: 'Нужен порядок' });
    const correct = event.items.every((item, i) => item.id === rankOrder[i]);
    player.trust = Math.max(0, Math.min(100, player.trust + (correct ? event.trustCorrect : event.trustWrong)));
    player.actions.push({ shift: player.shift, eventId, timestamp: new Date().toISOString(), description: `${event.title} → ${correct ? 'верно' : 'неверно'}`, correct });
    if (correct) {
      if (event.clue && !player.foundClues.includes(event.clue)) player.foundClues.push(event.clue);
      player.completedEvents.push(eventId); if (player.shift < 10) player.shift++;
      return res.json({ success: true, completed: true, player, foundCluesData: player.foundClues.map(id => cluesData.clues.find(c => c.id === id)).filter(Boolean) });
    }
    return res.json({ success: false, retry: true, message: 'Неверный порядок важности!', player });
  }

  // Смена 7: anomaly — нужно найти минимум 2 из 3 настоящих аномалий
  if (event.type === 'anomaly') {
    if (!selectedAnomalies || !Array.isArray(selectedAnomalies)) return res.status(400).json({ error: 'Нужно выбрать' });
    const found = selectedAnomalies.filter(a => event.anomalies.includes(a));
    if (found.length < 2) {
      player.trust = Math.max(0, Math.min(100, player.trust + (event.trustWrong || -10)));
      player.actions.push({ shift: player.shift, eventId, timestamp: new Date().toISOString(), description: `${event.title} → найдено ${found.length}/3`, correct: false });
      return res.json({ success: false, retry: true, message: 'Найдено мало аномалий. Ищите записи ERROR / WARN / DEBUG среди обычных INFO.', player });
    }
    const gain = found.length * event.trustPerFind;
    player.trust = Math.max(0, Math.min(100, player.trust + gain));
    player.actions.push({ shift: player.shift, eventId, timestamp: new Date().toISOString(), description: `${event.title} → найдено ${found.length}/3`, correct: true });
    if (event.clue && !player.foundClues.includes(event.clue)) player.foundClues.push(event.clue);
    player.completedEvents.push(eventId); if (player.shift < 10) player.shift++;
    return res.json({ success: true, completed: true, player, anomaliesFound: found.length, foundCluesData: player.foundClues.map(id => cluesData.clues.find(c => c.id === id)).filter(Boolean) });
  }

  // Смена 8: choice
  if (event.type === 'choice') {
    const resp = event.responses.find(r => r.id === choiceId);
    if (!resp) return res.status(400).json({ error: 'Invalid' });
    player.trust = Math.max(0, Math.min(100, player.trust + (resp.correct ? event.trustCorrect : event.trustWrong)));
    player.actions.push({ shift: player.shift, eventId, timestamp: new Date().toISOString(), description: `${event.title} → ${resp.correct ? 'верно' : 'неверно'}`, correct: resp.correct });
    if (resp.correct) {
      if (resp.clue && !player.foundClues.includes(resp.clue)) player.foundClues.push(resp.clue);
      player.completedEvents.push(eventId); if (player.shift < 10) player.shift++;
      return res.json({ success: true, completed: true, player, foundCluesData: player.foundClues.map(id => cluesData.clues.find(c => c.id === id)).filter(Boolean) });
    }
    return res.json({ success: false, retry: true, message: 'Неверный ответ!', player });
  }

  // Смена 10: quiz
  if (event.type === 'quiz') {
    const choice = event.choices.find(c => c.id === choiceId);
    if (!choice) return res.status(400).json({ error: 'Invalid' });
    player.trust = Math.max(0, Math.min(100, player.trust + (choice.correct ? event.trustCorrect : event.trustWrong)));
    player.actions.push({ shift: player.shift, eventId, timestamp: new Date().toISOString(), description: `${event.title} → ${choice.correct ? 'верно' : 'неверно'}`, correct: choice.correct });
    if (choice.correct) {
      if (event.clue && !player.foundClues.includes(event.clue)) player.foundClues.push(event.clue);
      player.completedEvents.push(eventId); if (player.shift < 10) player.shift++;
      return res.json({ success: true, completed: true, player, foundCluesData: player.foundClues.map(id => cluesData.clues.find(c => c.id === id)).filter(Boolean) });
    }
    return res.json({ success: false, retry: true, message: 'Неверно! Подумайте ещё.', player });
  }

  res.status(400).json({ error: 'Unknown event type' });
});

app.get('/api/events', (req, res) => {
  const event = eventsData.events.find(e => e.shift === parseInt(req.query.shift));
  event ? res.json(event) : res.status(404).json({ error: 'No event' });
});

app.get('/api/clues', (req, res) => {
  const player = players[req.query.playerId];
  if (!player) return res.json([]);
  res.json(player.foundClues.map(id => cluesData.clues.find(c => c.id === id)).filter(Boolean));
});

app.post('/api/reset', (req, res) => {
  const { playerId } = req.body;
  if (playerId && players[playerId]) delete players[playerId];
  res.json({ success: true });
});

app.listen(3000, () => console.log('🚀 Offline City backend on http://localhost:3000'));