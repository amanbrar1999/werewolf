const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const createView = require('./server/view');
const createEngine = require('./server/engine');
const registerHandlers = require('./server/handlers');

const app = express();
app.use(express.static(__dirname + '/public'));
const server = http.createServer(app);
const io = new Server(server);
const rooms = new Map();

const { update } = createView(io);
const engine = createEngine({ io, update });
registerHandlers({ io, rooms, update, engine });

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`Werewolf running on http://localhost:${port}`));
