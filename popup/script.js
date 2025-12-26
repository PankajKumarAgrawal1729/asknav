class AskNavApp {
    constructor() {
        this.allMessages = {};
        this.searchTerm = '';
        this.init();
    }

    init() {
        this.bindEvents();
        this.checkCurrentTab();
        this.setupMessageListener(); // Re-enable for conversation switching
    }

    bindEvents() {
        document.getElementById('searchInput').addEventListener('input', (e) => {
            this.searchTerm = e.target.value.toLowerCase();
            this.filterAndDisplayMessages();
        });

        // Refresh button reloads messages
        document.getElementById('refreshBtn').addEventListener('click', () => {
            this.loadMessages();
        });

        // Enter key search
        document.getElementById('searchInput').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                this.filterAndDisplayMessages();
            }
        });
        
        // Feedback button opens GitHub issues
        document.getElementById('feedbackBtn').addEventListener('click', () => {
            chrome.tabs.create({
                url: 'https://github.com/PankajKumarAgrawal1729/asknav/issues/new'
            });
        });
    }

    checkCurrentTab() {
        // Get current active tab to check if it's ChatGPT
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            const currentTab = tabs[0];
            const isChatGPTTab = this.isChatGPTUrl(currentTab.url);
            
            if (isChatGPTTab) {
                // Show normal interface for ChatGPT tabs
                this.showChatGPTInterface();
                this.loadMessages();
            } else {
                // Show message for non-ChatGPT tabs
                this.showNonChatGPTMessage();
            }
        });
    }

    isChatGPTUrl(url) {
        if (!url) return false;
        return url.includes('chat.openai.com') || url.includes('chatgpt.com');
    }

    showChatGPTInterface() {
        // Show the search and normal interface elements
        document.querySelector('.search-container').style.display = 'block';
        document.getElementById('tabContent').style.display = 'block';
        document.querySelector('.bottom-bar .stats').style.display = 'block';
        // Hide non-ChatGPT message if it exists
        const nonChatGPTMsg = document.getElementById('nonChatGPTMessage');
        if (nonChatGPTMsg) {
            nonChatGPTMsg.style.display = 'none';
        }
    }

    showNonChatGPTMessage() {
        // Hide search and normal interface
        document.querySelector('.search-container').style.display = 'none';
        document.getElementById('tabContent').style.display = 'none';
        document.querySelector('.bottom-bar .stats').style.display = 'none';
        
        // Create or show non-ChatGPT message
        let nonChatGPTMsg = document.getElementById('nonChatGPTMessage');
        if (!nonChatGPTMsg) {
            nonChatGPTMsg = document.createElement('div');
            nonChatGPTMsg.id = 'nonChatGPTMessage';
            nonChatGPTMsg.className = 'non-chatgpt-message';
            nonChatGPTMsg.innerHTML = `
                <div class="message-content">
                    <div class="icon">🤖</div>
                    <h3>Not on ChatGPT</h3>
                    <p>AskNav only works on ChatGPT pages. Please visit <a href="#" id="openChatGPT">ChatGPT</a> to see your conversation history.</p>
                    <button id="openChatGPTBtn" class="open-chatgpt-btn">Open ChatGPT</button>
                </div>
            `;
            document.querySelector('main').appendChild(nonChatGPTMsg);
            
            // Add click handlers for ChatGPT links
            nonChatGPTMsg.querySelector('#openChatGPT').addEventListener('click', (e) => {
                e.preventDefault();
                chrome.tabs.create({ url: 'https://chatgpt.com' });
            });
            
            nonChatGPTMsg.querySelector('#openChatGPTBtn').addEventListener('click', () => {
                chrome.tabs.create({ url: 'https://chatgpt.com' });
            });
        } else {
            nonChatGPTMsg.style.display = 'block';
        }
    }

    setupMessageListener() {
        // Listen for conversation changes and new messages
        chrome.runtime.onMessage.addListener((message) => {
            if (message.type === 'MESSAGES_UPDATED') {
                this.allMessages[message.tabId] = {
                    messages: message.messages,
                    url: message.url,
                    timestamp: message.timestamp || Date.now(),
                    title: message.conversationTitle || 'New Conversation'
                };
                this.filterAndDisplayMessages();
            }
        });

        // Listen for tab changes to update interface
        chrome.tabs.onActivated.addListener(() => {
            this.checkCurrentTab();
        });
        
        chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
            if (changeInfo.url) {
                this.checkCurrentTab();
            }
        });
    }

    loadMessages() {
        chrome.runtime.sendMessage({type: 'GET_ALL_MESSAGES'}, (response) => {
            if (response) {
                this.allMessages = response;
                this.filterAndDisplayMessages();
            }
        });
    }

    filterAndDisplayMessages() {
        const allMessagesArray = [];
        
        // Check if we have any conversations first
        if (Object.keys(this.allMessages).length === 0) {
            this.showNoMessages();
            return;
        }
        
        // Collect all messages from all conversations
        Object.entries(this.allMessages).forEach(([tabId, tab]) => {
            const conversationTitle = this.getTabTitle(tab.url, tabId);
            if (tab.messages) {
                Object.entries(tab.messages).forEach(([messageId, messageText]) => {
                    allMessagesArray.push({
                        messageId,
                        messageText,
                        tabId,
                        conversationTitle,
                        timestamp: tab.timestamp || 0
                    });
                });
            }
        });
        
        // Sort by timestamp (newest first)
        allMessagesArray.sort((a, b) => b.timestamp - a.timestamp);
        
        // Filter by search term
        let filteredMessages = allMessagesArray;
        if (this.searchTerm) {
            filteredMessages = allMessagesArray.filter(msg =>
                msg.messageText.toLowerCase().includes(this.searchTerm) ||
                msg.conversationTitle.toLowerCase().includes(this.searchTerm)
            );
        }
        
        this.displayMessages(filteredMessages);
        this.updateStats();
    }

    getTabTitle(url, tabId) {
        // First check if we have a stored title
        const tab = this.allMessages[tabId];
        if (tab && tab.title && tab.title !== 'New Conversation') {
            return tab.title;
        }
        
        // Fallback to simple conversation label
        return 'New Conversation';
    }

    displayMessages(messages) {
        const messagesList = document.getElementById('messagesList');
        messagesList.innerHTML = '';

        if (messages.length === 0) {
            const emptyDiv = document.createElement('div');
            emptyDiv.className = 'empty-state';
            emptyDiv.innerHTML = `
                <h3>No messages found</h3>
                <p>Try adjusting your search or check if the conversation is loaded.</p>
            `;
            messagesList.appendChild(emptyDiv);
            this.showNoMessages();
            return;
        }

        messages.forEach((msg) => {
            const messageDiv = document.createElement('div');
            messageDiv.className = 'message-item';
            messageDiv.addEventListener('click', () => this.navigateToMessage(msg.messageId, msg.tabId));

            const conversationLabel = document.createElement('div');
            conversationLabel.className = 'conversation-label';
            conversationLabel.textContent = msg.conversationTitle;

            const preview = document.createElement('div');
            preview.className = 'message-preview';
            
            // Highlight search terms
            let highlightedText = msg.messageText;
            if (this.searchTerm) {
                const regex = new RegExp(`(${this.escapeRegExp(this.searchTerm)})`, 'gi');
                highlightedText = msg.messageText.replace(regex, '<span class="highlight">$1</span>');
            }
            preview.innerHTML = highlightedText;

            const meta = document.createElement('div');
            meta.className = 'message-meta';
            
            const timestamp = document.createElement('span');
            timestamp.className = 'timestamp';
            timestamp.textContent = 'Click to navigate';

            meta.appendChild(timestamp);

            messageDiv.appendChild(conversationLabel);
            messageDiv.appendChild(preview);
            messageDiv.appendChild(meta);
            messagesList.appendChild(messageDiv);
        });

        this.hideNoMessages();
    }

    navigateToMessage(messageId, tabId) {
        chrome.runtime.sendMessage({
            type: 'NAVIGATE_TO_MESSAGE',
            tabId: tabId,
            messageId: messageId
        });
        
        // Show feedback
        this.showNavigationFeedback();
    }

    showNavigationFeedback() {
        const feedback = document.createElement('div');
        feedback.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            background: #10b981;
            color: white;
            padding: 12px 24px;
            border-radius: 8px;
            z-index: 1000;
            font-weight: 600;
        `;
        feedback.textContent = 'Navigating to message...';
        document.body.appendChild(feedback);

        setTimeout(() => {
            feedback.remove();
        }, 2000);
    }

    showNoMessages() {
        document.getElementById('noMessages').style.display = 'flex';
        document.getElementById('messagesContainer').style.display = 'none';
    }

    hideNoMessages() {
        document.getElementById('noMessages').style.display = 'none';
        document.getElementById('messagesContainer').style.display = 'flex';
    }

    updateStats() {
        const totalMessages = Object.values(this.allMessages).reduce((total, tab) => {
            return total + Object.keys(tab.messages || {}).length;
        }, 0);
        
        const totalConversations = Object.keys(this.allMessages).length;
        
        document.getElementById('messageCount').textContent = totalMessages;
        document.getElementById('conversationCount').textContent = totalConversations;
    }

    escapeRegExp(string) {
        return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
}

// Initialize the app when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new AskNavApp();
});