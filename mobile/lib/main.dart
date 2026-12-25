import 'package:flutter/material.dart';
import 'package:fluentui_system_icons/fluentui_system_icons.dart';
import 'package:http/http.dart' as http;
import 'package:http_parser/http_parser.dart';
import 'dart:convert';
import 'dart:io';
import 'dart:async';
import 'package:flutter/services.dart';
import 'package:file_picker/file_picker.dart';
import 'package:path_provider/path_provider.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:shared_preferences/shared_preferences.dart';

// Global memory API key store for the active app session
String globalGeminiApiKey = '';
bool globalIsDarkMode = true;

MediaType _getMediaType(String filename) {
  final parts = filename.split('.');
  if (parts.length < 2) {
    return MediaType('application', 'octet-stream');
  }
  final ext = parts.last.toLowerCase();
  switch (ext) {
    case 'pdf':
      return MediaType('application', 'pdf');
    case 'jpg':
    case 'jpeg':
      return MediaType('image', 'jpeg');
    case 'png':
      return MediaType('image', 'png');
    case 'gif':
      return MediaType('image', 'gif');
    case 'webp':
      return MediaType('image', 'webp');
    case 'tiff':
    case 'tif':
      return MediaType('image', 'tiff');
    case 'doc':
      return MediaType('application', 'msword');
    case 'docx':
      return MediaType('application', 'vnd.openxmlformats-officedocument.wordprocessingml.document');
    case 'xls':
      return MediaType('application', 'vnd.ms-excel');
    case 'xlsx':
      return MediaType('application', 'vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    case 'ppt':
      return MediaType('application', 'vnd.ms-powerpoint');
    case 'pptx':
      return MediaType('application', 'vnd.openxmlformats-officedocument.presentationml.presentation');
    case 'html':
    case 'htm':
      return MediaType('text', 'html');
    case 'txt':
      return MediaType('text', 'plain');
    default:
      return MediaType('application', 'octet-stream');
  }
}

void showCustomSnackBar({
  required BuildContext context,
  required String message,
  Color backgroundColor = Colors.blueAccent,
  IconData? icon,
  Duration duration = const Duration(seconds: 3),
}) {
  ScaffoldMessenger.of(context).hideCurrentSnackBar();
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(
      content: Row(
        children: [
          if (icon != null) ...[
            Icon(icon, color: Colors.white, size: 20),
            const SizedBox(width: 12),
          ],
          Expanded(
            child: Text(
              message,
              style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w500),
            ),
          ),
          const SizedBox(width: 8),
          GestureDetector(
            onTap: () {
              ScaffoldMessenger.of(context).hideCurrentSnackBar();
            },
            child: const Icon(
              Icons.close_rounded,
              color: Colors.white70,
              size: 20,
            ),
          ),
        ],
      ),
      backgroundColor: backgroundColor,
      behavior: SnackBarBehavior.floating,
      elevation: 6,
      margin: const EdgeInsets.all(16),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      duration: duration,
    ),
  );
}

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  
  // Load saved API Key permanently from local storage
  try {
    final prefs = await SharedPreferences.getInstance();
    globalGeminiApiKey = prefs.getString('gemini_api_key') ?? '';
    globalIsDarkMode = prefs.getBool('is_dark_mode') ?? true;
  } catch (e) {
    debugPrint("SharedPreferences load error: $e");
  }
  
  runApp(const OmniPdfApp());
}

// ─── Hybrid Backend Routing (Render = Lightweight, InstaBox = Heavy) ───────
const String kRenderBaseUrl = 'https://omnipdf-backed.onrender.com/api';
const String kInstaBoxBaseUrl = 'https://5000-agrkxurturazsr3vw7m74zkg6i.instabox.tech/api';

const Set<String> kHeavyTools = {
  'word-to-pdf',
  'pdf-to-word',
  'excel-to-pdf',
  'powerpoint-to-pdf',
  'pdf-to-excel',
  'pdf-to-powerpoint',
  'pdf-to-jpg',
  'pdf-to-pdfa',
  'grayscale-pdf',
  'ocr',
  'compare',
};

String getBackendBaseUrl(String toolId) {
  return kHeavyTools.contains(toolId) ? kInstaBoxBaseUrl : kRenderBaseUrl;
}

Future<Map<String, dynamic>> checkBackendStatus(String toolId) async {
  final baseUrl = getBackendBaseUrl(toolId);
  try {
    final res = await http
        .get(Uri.parse('$baseUrl/status'))
        .timeout(const Duration(milliseconds: 4500));
    if (res.statusCode != 200) {
      final isWaking = [429, 502, 503, 504].contains(res.statusCode);
      return {'waking': isWaking, 'busy': false, 'activeJobs': 0};
    }
    final data = jsonDecode(res.body);
    return {
      'waking': false,
      'busy': data['busy'] == true,
      'activeJobs': (data['activeJobs'] ?? 0) as int,
    };
  } catch (_) {
    return {'waking': true, 'busy': false, 'activeJobs': 0};
  }
}

class OmniPdfApp extends StatefulWidget {
  const OmniPdfApp({super.key});

  @override
  State<OmniPdfApp> createState() => _OmniPdfAppState();
}

class _OmniPdfAppState extends State<OmniPdfApp> {
  late ThemeMode _themeMode = globalIsDarkMode ? ThemeMode.dark : ThemeMode.light;

  Future<void> _toggleTheme() async {
    final nextDark = _themeMode != ThemeMode.dark;
    setState(() {
      _themeMode = nextDark ? ThemeMode.dark : ThemeMode.light;
      globalIsDarkMode = nextDark;
    });
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool('is_dark_mode', nextDark);
    } catch (e) {
      debugPrint('Theme save error: $e');
    }
  }

  ThemeData _buildM3Theme(Brightness brightness) {
    final colorScheme = ColorScheme.fromSeed(
      seedColor: const Color(0xFF2563EB),
      brightness: brightness,
    );
    return ThemeData(
      useMaterial3: true,
      colorScheme: colorScheme,
      scaffoldBackgroundColor: colorScheme.surface,
      fontFamily: 'Roboto',
      appBarTheme: AppBarTheme(
        backgroundColor: colorScheme.surface,
        foregroundColor: colorScheme.onSurface,
        elevation: 0,
        scrolledUnderElevation: 2,
        centerTitle: false,
      ),
      cardTheme: CardThemeData(
        color: colorScheme.surfaceContainerLow,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: colorScheme.outlineVariant.withValues(alpha: 0.6)),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: colorScheme.surfaceContainerHighest.withValues(alpha: 0.45),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: colorScheme.outlineVariant),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: colorScheme.outlineVariant),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'OmniPDF',
      debugShowCheckedModeBanner: false,
      themeMode: _themeMode,
      theme: _buildM3Theme(Brightness.light),
      darkTheme: _buildM3Theme(Brightness.dark),
      home: DashboardScreen(
        isDarkMode: _themeMode == ThemeMode.dark,
        onToggleTheme: _toggleTheme,
      ),
    );
  }
}

class DashboardScreen extends StatefulWidget {
  final bool isDarkMode;
  final VoidCallback onToggleTheme;

  const DashboardScreen({
    super.key,
    required this.isDarkMode,
    required this.onToggleTheme,
  });

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  bool _isSearching = false;
  final TextEditingController _searchController = TextEditingController();
  String _searchQuery = '';
  String _selectedCategory = 'All';
  int _navIndex = 0;

  @override
  void initState() {
    super.initState();
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }
  
  final List<Map<String, dynamic>> _tools = [
    {
      'id': 'merge',
      'name': 'Merge PDF',
      'desc': 'Combine multiple PDFs into a single document.',
      'color': const Color(0xFFF97316),
      'icon': FluentIcons.document_add_24_filled,
    },
    {
      'id': 'split',
      'name': 'Split PDF',
      'desc': 'Separate one page or a whole set from a PDF.',
      'color': const Color(0xFFFF5722),
      'icon': FluentIcons.cut_24_filled,
    },
    {
      'id': 'compress',
      'name': 'Compress PDF',
      'desc': 'Reduce file size while keeping high quality.',
      'color': const Color(0xFF22C55E),
      'icon': FluentIcons.arrow_minimize_24_filled,
    },
    {
      'id': 'pdf-to-jpg',
      'name': 'PDF to JPG',
      'desc': 'Convert PDF pages into high quality JPGs.',
      'color': const Color(0xFFEAB308),
      'icon': FluentIcons.image_multiple_24_filled,
    },
    {
      'id': 'jpg-to-pdf',
      'name': 'JPG to PDF',
      'desc': 'Convert JPG/PNG images into a PDF file.',
      'color': const Color(0xFFCA8A04),
      'icon': FluentIcons.image_24_filled,
    },
    {
      'id': 'ai_summarizer',
      'name': 'AI Summarizer',
      'desc': 'Get structured executive summaries via Groq AI.',
      'color': const Color(0xFF8B5CF6),
      'icon': FluentIcons.sparkle_24_filled,
    },

    {
      'id': 'watermark',
      'name': 'Watermark',
      'desc': 'Stamp an opacity text over your PDF.',
      'color': const Color(0xFFEC4899),
      'icon': FluentIcons.drop_24_filled,
    },
    {
      'id': 'page-numbers',
      'name': 'Page Numbers',
      'desc': 'Number your pages starting from any value.',
      'color': const Color(0xFF14B8A6),
      'icon': FluentIcons.number_symbol_square_24_filled,
    },
    {
      'id': 'rotate',
      'name': 'Rotate PDF',
      'desc': 'Rotate pages by 90, 180 or 270 degrees.',
      'color': const Color(0xFF06B6D4),
      'icon': FluentIcons.arrow_rotate_clockwise_24_filled,
    },
    {
      'id': 'remove-pages',
      'name': 'Remove Pages',
      'desc': 'Delete selected pages from your PDF file.',
      'color': const Color(0xFFEF4444),
      'icon': FluentIcons.document_dismiss_24_filled,
    },
    {
      'id': 'extract-pages',
      'name': 'Extract Pages',
      'desc': 'Extract page ranges into a new document.',
      'color': const Color(0xFFD946EF),
      'icon': FluentIcons.bookmark_24_filled,
    },
    {
      'id': 'organize-pdf',
      'name': 'Organize PDF',
      'desc': 'Rearrange the pages in a custom order.',
      'color': const Color(0xFF64748B),
      'icon': FluentIcons.grid_24_filled,
    },
    {
      'id': 'protect',
      'name': 'Protect PDF',
      'desc': 'Encrypt your PDF with password restrictions.',
      'color': const Color(0xFF3B82F6),
      'icon': FluentIcons.lock_closed_24_filled,
    },
    {
      'id': 'unlock',
      'name': 'Unlock PDF',
      'desc': 'Remove password lock from protected files.',
      'color': const Color(0xFF0284C7),
      'icon': FluentIcons.lock_open_24_filled,
    },
    {
      'id': 'repair',
      'name': 'Repair PDF',
      'desc': 'Fix structural corruption in PDF files.',
      'color': const Color(0xFF84CC16),
      'icon': FluentIcons.wrench_24_filled,
    },
    {
      'id': 'ocr',
      'name': 'OCR PDF',
      'desc': 'Convert scanned PDF using Groq AI. Requires Groq Key.',
      'color': const Color(0xFF10B981),
      'icon': FluentIcons.scan_text_24_filled,
    },
    {
      'id': 'word-to-pdf',
      'name': 'Word to PDF',
      'desc': 'Convert DOCX files into PDF documents.',
      'color': const Color(0xFF2563EB),
      'icon': FluentIcons.document_text_24_filled,
    },
    {
      'id': 'powerpoint-to-pdf',
      'name': 'PowerPoint to PDF',
      'desc': 'Convert PPTX slides into PDF documents.',
      'color': const Color(0xFFEA580C),
      'icon': FluentIcons.slide_text_24_filled,
    },
    {
      'id': 'excel-to-pdf',
      'name': 'Excel to PDF',
      'desc': 'Convert XLSX spreadsheets into PDF.',
      'color': const Color(0xFF16A34A),
      'icon': FluentIcons.table_24_filled,
    },
    {
      'id': 'html-to-pdf',
      'name': 'HTML to PDF',
      'desc': 'Convert HTML pages into PDF documents.',
      'color': const Color(0xFF0D9488),
      'icon': FluentIcons.code_24_filled,
    },
    {
      'id': 'pdf-to-word',
      'name': 'PDF to Word',
      'desc': 'Convert PDF to editable DOCX (AI optional).',
      'color': const Color(0xFF3B82F6),
      'icon': FluentIcons.document_edit_24_filled,
    },
    {
      'id': 'pdf-to-powerpoint',
      'name': 'PDF to PowerPoint',
      'desc': 'Convert PDF to editable PPTX (AI optional).',
      'color': const Color(0xFFF97316),
      'icon': FluentIcons.slide_layout_24_filled,
    },
    {
      'id': 'pdf-to-excel',
      'name': 'PDF to Excel',
      'desc': 'Extract tables from PDF to XLSX (AI optional).',
      'color': const Color(0xFF22C55E),
      'icon': FluentIcons.table_simple_24_filled,
    },
    {
      'id': 'pdf-to-pdfa',
      'name': 'PDF to PDF/A',
      'desc': 'Convert PDF to archive standard PDF/A.',
      'color': const Color(0xFF64748B),
      'icon': FluentIcons.archive_24_filled,
    },
    {
      'id': 'crop',
      'name': 'Crop PDF',
      'desc': 'Crop page margins by a percentage.',
      'color': const Color(0xFF06B6D4),
      'icon': FluentIcons.crop_24_filled,
    },

    {
      'id': 'pdf-forms',
      'name': 'Flatten PDF Forms',
      'desc': 'Flatten interactive PDF form fields.',
      'color': const Color(0xFFF43F5E),
      'icon': FluentIcons.form_24_filled,
    },
    {
      'id': 'sign',
      'name': 'Sign PDF',
      'desc': 'Place a text signature on the last page.',
      'color': const Color(0xFFEC4899),
      'icon': FluentIcons.signature_24_filled,
    },
    {
      'id': 'redact',
      'name': 'Redact PDF',
      'desc': 'Permanently blackout sensitive text.',
      'color': const Color(0xFF1E293B),
      'icon': FluentIcons.eye_off_24_filled,
    },
    {
      'id': 'compare',
      'name': 'Compare PDF',
      'desc': 'Diff two PDFs and generate report.',
      'color': const Color(0xFF6366F1),
      'icon': FluentIcons.document_split_hint_24_filled,
    },
    {
      'id': 'translate-pdf',
      'name': 'Translate PDF',
      'desc': 'Translate PDF to Hindi, Bengali, Spanish & more.',
      'color': const Color(0xFF0EA5E9),
      'icon': FluentIcons.translate_24_filled,
    },
    {
      'id': 'chat-pdf',
      'name': 'Chat with PDF',
      'desc': 'Ask questions about your PDF using AI.',
      'color': const Color(0xFF8B5CF6),
      'icon': FluentIcons.chat_24_filled,
    },
    {
      'id': 'header-footer',
      'name': 'Header & Footer',
      'desc': 'Add custom headers and footers on every page.',
      'color': const Color(0xFF0284C7),
      'icon': FluentIcons.document_header_24_filled,
    },
    {
      'id': 'grayscale-pdf',
      'name': 'Grayscale PDF',
      'desc': 'Convert color PDFs to print-ready B&W.',
      'color': const Color(0xFF475569),
      'icon': FluentIcons.dark_theme_24_filled,
    },
    {
      'id': 'resize-pdf',
      'name': 'Resize to A4',
      'desc': 'Standardize pages to uniform A4 or Letter.',
      'color': const Color(0xFF0D9488),
      'icon': FluentIcons.full_screen_maximize_24_filled,
    },
  ];

  String _getToolCategory(String id) {
    if (['merge', 'split', 'remove-pages', 'extract-pages', 'organize-pdf', 'scan-to-pdf'].contains(id)) {
      return 'Organize';
    }
    if (['jpg-to-pdf', 'word-to-pdf', 'powerpoint-to-pdf', 'excel-to-pdf', 'html-to-pdf', 'pdf-to-jpg', 'pdf-to-word', 'pdf-to-powerpoint', 'pdf-to-excel', 'pdf-to-pdfa'].contains(id)) {
      return 'Convert';
    }
    if (['protect', 'unlock', 'redact', 'compare'].contains(id)) {
      return 'Security';
    }
    if (['ai_summarizer', 'ocr', 'translate-pdf', 'chat-pdf'].contains(id)) {
      return 'AI';
    }
    return 'Edit & Sign';
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final categories = ['All', 'Organize', 'Convert', 'Edit & Sign', 'Security', 'AI'];

    return Scaffold(
      appBar: AppBar(
        title: _isSearching
            ? TextField(
                controller: _searchController,
                autofocus: true,
                style: TextStyle(color: cs.onSurface, fontSize: 16),
                decoration: InputDecoration(
                  hintText: 'Search tools...',
                  hintStyle: TextStyle(color: cs.onSurfaceVariant),
                  border: InputBorder.none,
                  filled: false,
                ),
                onChanged: (val) {
                  setState(() {
                    _searchQuery = val;
                  });
                },
              )
            : Row(
                children: [
                  Container(
                    width: 30,
                    height: 30,
                    decoration: BoxDecoration(
                      color: cs.primaryContainer,
                      borderRadius: BorderRadius.circular(9),
                    ),
                    child: Icon(FluentIcons.document_pdf_24_filled, size: 18, color: cs.onPrimaryContainer),
                  ),
                  const SizedBox(width: 10),
                  Text(
                    'OmniPDF',
                    style: TextStyle(fontWeight: FontWeight.w700, color: cs.onSurface),
                  ),
                ],
              ),
        actions: [
          if (_isSearching)
            IconButton(
              icon: const Icon(Icons.clear),
              onPressed: () {
                _searchController.clear();
                setState(() {
                  _searchQuery = '';
                });
              },
            ),
          IconButton(
            icon: Icon(_isSearching ? Icons.close : Icons.search),
            onPressed: () {
              setState(() {
                _isSearching = !_isSearching;
                if (!_isSearching) {
                  _searchController.clear();
                  _searchQuery = '';
                }
              });
            },
          ),
          IconButton(
            tooltip: widget.isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode',
            icon: Icon(widget.isDarkMode ? Icons.light_mode_outlined : Icons.dark_mode_outlined),
            onPressed: widget.onToggleTheme,
          ),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _navIndex,
        onDestinationSelected: (idx) {
          if (idx == 2) {
            Navigator.push(
              context,
              MaterialPageRoute(builder: (context) => const SettingsScreen()),
            );
            return;
          }
          setState(() {
            _navIndex = idx;
            _selectedCategory = idx == 1 ? 'AI' : 'All';
          });
        },
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.grid_view_outlined),
            selectedIcon: Icon(Icons.grid_view_rounded),
            label: 'Tools',
          ),
          NavigationDestination(
            icon: Icon(Icons.auto_awesome_outlined),
            selectedIcon: Icon(Icons.auto_awesome),
            label: 'AI Suite',
          ),
          NavigationDestination(
            icon: Icon(Icons.settings_outlined),
            selectedIcon: Icon(Icons.settings),
            label: 'Settings',
          ),
        ],
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          child: Padding(
            padding: const EdgeInsets.all(16.0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  _navIndex == 1 ? 'AI PDF Intelligence' : 'Every PDF tool you need',
                  style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                        fontWeight: FontWeight.w700,
                        color: cs.onSurface,
                      ),
                ),
                const SizedBox(height: 4),
                Text(
                  _navIndex == 1
                      ? 'Summarize, translate, OCR, or chat with any PDF'
                      : 'Fast, modular tools powered by Material 3',
                  style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        color: cs.onSurfaceVariant,
                      ),
                ),
                const SizedBox(height: 16),
                SizedBox(
                  height: 40,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    itemCount: categories.length,
                    separatorBuilder: (_, __) => const SizedBox(width: 8),
                    itemBuilder: (context, idx) {
                      final cat = categories[idx];
                      final selected = _selectedCategory == cat;
                      return FilterChip(
                        label: Text(cat),
                        selected: selected,
                        onSelected: (_) {
                          setState(() {
                            _selectedCategory = cat;
                            _navIndex = cat == 'AI' ? 1 : 0;
                          });
                        },
                      );
                    },
                  ),
                ),
                const SizedBox(height: 18),
                LayoutBuilder(
                  builder: (context, constraints) {
                    final double screenWidth = constraints.maxWidth;
                    final double textScale = MediaQuery.of(context).textScaler.scale(1.0);
                    final int crossAxisCount = screenWidth > 900 ? 4 : (screenWidth > 600 ? 3 : 2);
                    final double totalSpacing = (crossAxisCount - 1) * 12.0;
                    final double cellWidth = (screenWidth - totalSpacing) / crossAxisCount;
                    final double childAspectRatio = (cellWidth / (112 + 54 * textScale)).clamp(0.72, 1.25);

                    final filteredTools = _tools.where((tool) {
                      final name = (tool['name'] as String).toLowerCase();
                      final desc = (tool['desc'] as String).toLowerCase();
                      final query = _searchQuery.toLowerCase();
                      final matchesSearch = name.contains(query) || desc.contains(query);
                      final matchesCat = _selectedCategory == 'All' || _getToolCategory(tool['id'] as String) == _selectedCategory;
                      return matchesSearch && matchesCat;
                    }).toList();

                    if (filteredTools.isEmpty) {
                      return Center(
                        child: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 40.0),
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Icon(Icons.search_off_rounded, size: 64, color: cs.onSurfaceVariant.withValues(alpha: 0.5)),
                              const SizedBox(height: 16),
                              Text(
                                'No tools found matching "$_searchQuery"',
                                style: TextStyle(color: cs.onSurfaceVariant, fontSize: 14),
                              ),
                            ],
                          ),
                        ),
                      );
                    }

                    return GridView.builder(
                      shrinkWrap: true,
                      physics: const NeverScrollableScrollPhysics(),
                      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: crossAxisCount,
                        crossAxisSpacing: 12,
                        mainAxisSpacing: 12,
                        childAspectRatio: childAspectRatio,
                      ),
                      itemCount: filteredTools.length,
                      itemBuilder: (context, index) {
                        final tool = filteredTools[index];
                        final Color accent = tool['color'] as Color;
                        return Card(
                          clipBehavior: Clip.antiAlias,
                          child: InkWell(
                            onTap: () {
                              Navigator.push(
                                context,
                                MaterialPageRoute(
                                  builder: (context) => ToolRunnerScreen(tool: tool),
                                ),
                              );
                            },
                            child: Padding(
                              padding: const EdgeInsets.all(14.0),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Container(
                                    padding: const EdgeInsets.all(10),
                                    decoration: BoxDecoration(
                                      color: accent.withValues(alpha: 0.14),
                                      borderRadius: BorderRadius.circular(12),
                                    ),
                                    child: Icon(
                                      tool['icon'],
                                      color: accent,
                                      size: 24,
                                    ),
                                  ),
                                  const SizedBox(height: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      mainAxisAlignment: MainAxisAlignment.end,
                                      children: [
                                        Text(
                                          tool['name'],
                                          style: TextStyle(
                                            fontSize: 15,
                                            fontWeight: FontWeight.w600,
                                            color: cs.onSurface,
                                          ),
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                        const SizedBox(height: 3),
                                        Text(
                                          tool['desc'],
                                          maxLines: 2,
                                          overflow: TextOverflow.ellipsis,
                                          style: TextStyle(
                                            fontSize: 11.5,
                                            color: cs.onSurfaceVariant,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        );
                      },
                    );
                  },
                ),
                const SizedBox(height: 24),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class ToolRunnerScreen extends StatefulWidget {
  final Map<String, dynamic> tool;

  const ToolRunnerScreen({super.key, required this.tool});

  @override
  State<ToolRunnerScreen> createState() => _ToolRunnerScreenState();
}

class _ToolRunnerScreenState extends State<ToolRunnerScreen> {
  bool _isProcessing = false;
  bool _isPickingFile = false;
  double _progress = 0.0;
  Timer? _progressTimer;

  void _startProgressTimer({double startValue = 0.1}) {
    _progressTimer?.cancel();
    _progress = startValue;
    _progressTimer = Timer.periodic(const Duration(milliseconds: 300), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      setState(() {
        if (_progress >= 0.98) {
          _progress = (_progress + 0.001).clamp(0.0, 0.995);
        } else {
          // As we approach 100%, slow down the increments logarithmically
          double remaining = 1.0 - _progress;
          double increment = remaining * 0.15; // Logarithmic decay step
          if (increment < 0.005) increment = 0.005;
          _progress = (_progress + increment).clamp(0.0, 0.98);
        }
      });
    });
  }

  void _stopProgressTimer() {
    _progressTimer?.cancel();
    _progressTimer = null;
  }

  List<PlatformFile> _pickedFiles = [];

  // Success screen controllers
  bool _isCompleted = false;
  String? _responseDataBase64;
  List<Map<String, dynamic>> _processedFiles = [];
  String? _summaryText;
  String _successMessage = 'Your PDF has been processed successfully!';
  String _actionText = 'Download Processed PDF';

  late final TextEditingController _keyController;
  late final TextEditingController _targetSizeController;
  late final TextEditingController _protectPasswordController;
  
  // New tool controllers & states
  late final TextEditingController _splitPageRangesController;
  late final TextEditingController _watermarkTextController;
  late final TextEditingController _watermarkFontSizeController;
  late final TextEditingController _pageNumStartController;
  late final TextEditingController _pageNumPrefixController;
  late final TextEditingController _rotatePagesController;
  late final TextEditingController _removePagesController;
  late final TextEditingController _extractPagesController;
  late final TextEditingController _organizePagesController;
  late final TextEditingController _cropLeftController;
  late final TextEditingController _cropTopController;
  late final TextEditingController _cropRightController;
  late final TextEditingController _cropBottomController;
  late final TextEditingController _signatureTextController;
  late final TextEditingController _redactTermController;
  late final TextEditingController _headerTextController;
  late final TextEditingController _footerTextController;
  late final TextEditingController _hfFontSizeController;
  late final TextEditingController _chatQuestionController;
  late final TextEditingController _htmlUrlController;

  String _signPosition = 'bottom-right';
  String _signPages = 'last';
  bool _signIncludeDate = true;
  String _resizeTargetSize = 'a4-portrait';
  String _translateLang = 'Hindi';

  double _compressionPercent = 50.0;
  String _splitMode = 'all'; // 'all', 'half', 'range'
  double _watermarkOpacity = 0.15;
  String _watermarkPosition = 'center';
  String _pageNumPosition = 'bottom-center';
  String _rotateAngle = '90';
  String _organizeMode = 'reverse'; // 'reverse', 'normal', 'custom'
  int? _pageCount;
  bool _saveKeyPermanently = true;

  bool _isOptionsExpanded = false;
  bool _obscurePassword = true;


  @override
  void initState() {
    super.initState();
    _keyController = TextEditingController(text: globalGeminiApiKey);
    _saveKeyPermanently = true; // default to true to auto-save entered keys
    _targetSizeController = TextEditingController(text: '500');
    _protectPasswordController = TextEditingController();
    
    _splitPageRangesController = TextEditingController();
    _watermarkTextController = TextEditingController(text: 'OmniPDF');
    _watermarkFontSizeController = TextEditingController(text: '40');
    _pageNumStartController = TextEditingController(text: '1');
    _pageNumPrefixController = TextEditingController();
    _rotatePagesController = TextEditingController(text: 'all');
    _removePagesController = TextEditingController();
    _extractPagesController = TextEditingController();
    _organizePagesController = TextEditingController();
    _cropLeftController = TextEditingController(text: '10');
    _cropTopController = TextEditingController(text: '10');
    _cropRightController = TextEditingController(text: '10');
    _cropBottomController = TextEditingController(text: '10');
    _signatureTextController = TextEditingController(text: 'Signed by OmniPDF');
    _redactTermController = TextEditingController();
    _headerTextController = TextEditingController();
    _footerTextController = TextEditingController(text: 'Page {page} of {total}');
    _hfFontSizeController = TextEditingController(text: '10');
    _chatQuestionController = TextEditingController();
    _htmlUrlController = TextEditingController();

    // Silently warm up target server (Render or InstaBox)
    checkBackendStatus(widget.tool['id']);

    // Auto-expand options panel for tools that have required or key settings
    const toolsWithSettings = [
      'protect', 'unlock', 'compress', 'split', 'watermark', 'page-numbers',
      'rotate', 'remove-pages', 'extract-pages', 'organize-pdf', 'crop',
      'sign', 'redact', 'ai_summarizer', 'ocr',
      'pdf-to-word', 'pdf-to-powerpoint', 'pdf-to-excel',
      'header-footer', 'resize-pdf', 'translate-pdf', 'chat-pdf',
    ];
    if (toolsWithSettings.contains(widget.tool['id'])) {
      _isOptionsExpanded = true;
    }
  }

  @override
  void dispose() {
    _progressTimer?.cancel();
    _keyController.dispose();
    _targetSizeController.dispose();
    _protectPasswordController.dispose();
    
    _splitPageRangesController.dispose();
    _watermarkTextController.dispose();
    _watermarkFontSizeController.dispose();
    _pageNumStartController.dispose();
    _pageNumPrefixController.dispose();
    _rotatePagesController.dispose();
    _removePagesController.dispose();
    _extractPagesController.dispose();
    _organizePagesController.dispose();
    _cropLeftController.dispose();
    _cropTopController.dispose();
    _cropRightController.dispose();
    _cropBottomController.dispose();
    _signatureTextController.dispose();
    _redactTermController.dispose();
    _headerTextController.dispose();
    _footerTextController.dispose();
    _hfFontSizeController.dispose();
    _chatQuestionController.dispose();
    _htmlUrlController.dispose();
    super.dispose();
  }

  void _detectPageCount() async {
    if (_pickedFiles.isEmpty) {
      setState(() {
        _pageCount = null;
      });
      return;
    }
    final file = _pickedFiles.first;
    final isPdf = file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setState(() {
        _pageCount = null;
      });
      return;
    }

    try {
      List<int>? bytes;
      if (file.bytes != null) {
        bytes = file.bytes;
      } else if (file.path != null) {
        final ioFile = File(file.path!);
        if (await ioFile.exists()) {
          bytes = await ioFile.readAsBytes();
        }
      }
      if (bytes != null) {
        // 1. Password-Protected Check
        final content = String.fromCharCodes(bytes);
        final isEncrypted = content.contains('/Encrypt');
        if (isEncrypted && widget.tool['id'] != 'unlock') {
          setState(() {
            _pickedFiles.clear();
            _pageCount = null;
          });
          if (mounted) {
            showCustomSnackBar(
              context: context,
              message: "This PDF is password-protected. Please decrypt it using the 'Unlock PDF' tool first.",
              backgroundColor: Colors.redAccent,
              icon: Icons.lock_outline_rounded,
            );
          }
          return;
        }

        if (widget.tool['id'] == 'unlock' && !isEncrypted) {
          setState(() {
            _pickedFiles.clear();
            _pageCount = null;
          });
          if (mounted) {
            showCustomSnackBar(
              context: context,
              message: "This PDF is not password-protected. It does not need to be unlocked.",
              backgroundColor: Colors.redAccent,
              icon: Icons.lock_open_rounded,
            );
          }
          return;
        }

        // 2. Page Count Detection (skip for unlock — encrypted PDFs can't be parsed)
        if (widget.tool['id'] != 'unlock') {
          final count = _parsePdfPageCount(bytes);
          if (count == 0 || count == null) {
            setState(() {
              _pickedFiles.clear();
              _pageCount = null;
            });
            if (mounted) {
              showCustomSnackBar(
                context: context,
                message: "This PDF document contains no pages.",
                backgroundColor: Colors.redAccent,
                icon: Icons.error_outline_rounded,
              );
            }
            return;
          }

          // 3. 1-Page PDF Split check
          if (widget.tool['id'] == 'split' && count == 1) {
            setState(() {
              _pickedFiles.clear();
              _pageCount = null;
            });
            if (mounted) {
              showCustomSnackBar(
                context: context,
                message: "This PDF has only 1 page. A single-page PDF document cannot be split.",
                backgroundColor: Colors.redAccent,
                icon: Icons.error_outline_rounded,
              );
            }
            return;
          }

          setState(() {
            _pageCount = count;
          });
        }

      } else {
        setState(() {
          _pageCount = null;
        });
      }
    } catch (e) {
      debugPrint('Error loading PDF for page detection: $e');
      setState(() {
        _pageCount = null;
      });
    }
  }

  int? _parsePdfPageCount(List<int> bytes) {
    try {
      final content = String.fromCharCodes(bytes);
      
      // Look for "/Type /Pages /Count N" or similar
      final regExp = RegExp(r'\/Type\s*\/Pages[\s\S]*?\/Count\s*(\d+)');
      final match = regExp.firstMatch(content);
      if (match != null) {
        return int.tryParse(match.group(1) ?? '');
      }
      
      // Sometimes /Count N comes before /Type /Pages
      final regExpReverse = RegExp(r'\/Count\s*(\d+)[\s\S]*?\/Type\s*\/Pages');
      final matchReverse = regExpReverse.firstMatch(content);
      if (matchReverse != null) {
        return int.tryParse(matchReverse.group(1) ?? '');
      }
      
      // Fallback: search for all /Count N and find the maximum number
      final fallbackRegExp = RegExp(r'\/Count\s*(\d+)');
      final matches = fallbackRegExp.allMatches(content);
      if (matches.isNotEmpty) {
        int maxCount = 0;
        for (final m in matches) {
          final val = int.tryParse(m.group(1) ?? '');
          if (val != null && val > maxCount) {
            maxCount = val;
          }
        }
        if (maxCount > 0) return maxCount;
      }
    } catch (e) {
      debugPrint('Error parsing PDF page count: $e');
    }
    return null;
  }

  void _pickFiles() async {
    try {
      final isJpgToPdf = widget.tool['id'] == 'jpg-to-pdf';
      List<String>? allowedExtensions = ['pdf'];
      FileType fileType = FileType.custom;

      if (isJpgToPdf) {
        fileType = FileType.image;
        allowedExtensions = null;
      } else if (widget.tool['id'] == 'word-to-pdf') {
        allowedExtensions = ['docx'];
      } else if (widget.tool['id'] == 'powerpoint-to-pdf') {
        allowedExtensions = ['pptx'];
      } else if (widget.tool['id'] == 'excel-to-pdf') {
        allowedExtensions = ['xlsx'];
      } else if (widget.tool['id'] == 'html-to-pdf') {
        allowedExtensions = ['html', 'htm'];
      }

      final bool allowMultiple = ['merge', 'jpg-to-pdf', 'compare', 'compress'].contains(widget.tool['id']);

      final result = await FilePicker.platform.pickFiles(
        type: fileType,
        allowedExtensions: allowedExtensions,
        allowMultiple: allowMultiple,
      );
      if (!mounted) return;
      if (result != null && result.files.isNotEmpty) {
        final List<PlatformFile> validFiles = [];
        const double maxCombinedLimit = 15.0 * 1024.0 * 1024.0;
        double currentTotalSize = 0.0;
        for (var f in _pickedFiles) {
          currentTotalSize += f.size.toDouble();
        }

        if (!allowMultiple) {
          final file = result.files.first;
          if (file.size > maxCombinedLimit) {
            showCustomSnackBar(
              context: context,
              message: '"${file.name}" is too large. Maximum allowed size is 15MB.',
              backgroundColor: Colors.redAccent,
              icon: Icons.error_outline_rounded,
            );
          } else {
            validFiles.add(file);
          }
        } else {
          final List<String> skippedNames = [];
          for (var file in result.files) {
            if (currentTotalSize + file.size <= maxCombinedLimit) {
              validFiles.add(file);
              currentTotalSize += file.size.toDouble();
            } else {
              skippedNames.add(file.name);
            }
          }

          if (skippedNames.isNotEmpty) {
            showCustomSnackBar(
              context: context,
              message: 'Some files were skipped to stay within the 15MB combined limit: ${skippedNames.join(', ')}.',
              backgroundColor: Colors.orangeAccent,
              icon: Icons.warning_amber_rounded,
            );
          }
        }

        if (validFiles.isNotEmpty) {
          setState(() {
            if (allowMultiple) {
              if (widget.tool['id'] == 'compress' && _pickedFiles.length + validFiles.length > 10) {
                showCustomSnackBar(
                  context: context,
                  message: 'Maximum upload limit is 10 files for compression.',
                  backgroundColor: Colors.redAccent,
                  icon: Icons.error_outline_rounded,
                );
                // add up to 10
                final spaceLeft = 10 - _pickedFiles.length;
                if (spaceLeft > 0) {
                  _pickedFiles.addAll(validFiles.take(spaceLeft));
                }
              } else if (widget.tool['id'] == 'compare' && _pickedFiles.length + validFiles.length > 2) {
                showCustomSnackBar(
                  context: context,
                  message: 'Compare PDF tool accepts exactly 2 files.',
                  backgroundColor: Colors.redAccent,
                  icon: Icons.error_outline_rounded,
                );
                final spaceLeft = 2 - _pickedFiles.length;
                if (spaceLeft > 0) {
                  _pickedFiles.addAll(validFiles.take(spaceLeft));
                }
              } else {
                _pickedFiles.addAll(validFiles);
              }
            } else {
              _pickedFiles = [validFiles.first];
            }
          });
          _detectPageCount();
        }
      }
    } catch (e) {
      if (!mounted) return;
      setState(() { _isPickingFile = false; });
      showCustomSnackBar(
        context: context,
        message: 'Failed to pick files: $e',
        backgroundColor: Colors.redAccent,
        icon: Icons.error_outline_rounded,
      );
    }
  }

  Future<bool> _ensureBackendAwake() async {
    bool dialogOpen = false;
    String mode = 'waking';
    int activeJobs = 0;

    void showWaitDialog() {
      if (dialogOpen || !mounted) return;
      dialogOpen = true;
      showDialog(
        context: context,
        barrierDismissible: false,
        builder: (ctx) => PopScope(
          canPop: false,
          child: AlertDialog(
            icon: const SizedBox(
              width: 32,
              height: 32,
              child: CircularProgressIndicator(strokeWidth: 3),
            ),
            title: Text(
              mode == 'waking' ? 'Please wait, starting server...' : "You're in queue",
              textAlign: TextAlign.center,
            ),
            content: Text(
              mode == 'waking'
                  ? 'Free server is waking up from sleep. Your task will start automatically in a few seconds.'
                  : 'Server is currently busy ($activeJobs active jobs). Your request will start automatically.',
              textAlign: TextAlign.center,
            ),
          ),
        ),
      );
    }

    final slowTimer = Timer(const Duration(seconds: 2), () {
      showWaitDialog();
    });

    var status = await checkBackendStatus(widget.tool['id']);
    slowTimer.cancel();

    if (status['waking'] == true || status['busy'] == true) {
      mode = status['waking'] == true ? 'waking' : 'queue';
      activeJobs = (status['activeJobs'] ?? 0) as int;
      showWaitDialog();
      final deadline = DateTime.now().add(const Duration(seconds: 75));
      while ((status['waking'] == true || status['busy'] == true) &&
          DateTime.now().isBefore(deadline) &&
          mounted) {
        await Future.delayed(const Duration(milliseconds: 2500));
        status = await checkBackendStatus(widget.tool['id']);
        mode = status['waking'] == true ? 'waking' : 'queue';
        activeJobs = (status['activeJobs'] ?? 0) as int;
      }
    }

    if (dialogOpen && mounted) {
      Navigator.of(context, rootNavigator: true).pop();
    }
    return true;
  }

  void _runOperation() async {
    final isUrlOnlyHtml = widget.tool['id'] == 'html-to-pdf' && _htmlUrlController.text.trim().isNotEmpty;
    if (_pickedFiles.isEmpty && !isUrlOnlyHtml) {
      showCustomSnackBar(
        context: context,
        message: 'Please pick file(s) first.',
        backgroundColor: Colors.redAccent,
        icon: Icons.error_outline_rounded,
      );
      return;
    }

    final apiKey = _keyController.text.trim();
    final isAiRequired = ['ai_summarizer', 'ocr', 'translate-pdf', 'chat-pdf'].contains(widget.tool['id']);

    if (isAiRequired && apiKey.isEmpty) {
      showCustomSnackBar(
        context: context,
        message: 'A Groq API key must be provided to use this tool.',
        backgroundColor: Colors.redAccent,
        icon: Icons.error_outline_rounded,
      );
      return;
    }
    if (widget.tool['id'] == 'chat-pdf' && _chatQuestionController.text.trim().isEmpty) {
      showCustomSnackBar(
        context: context,
        message: 'Please enter a question about your PDF.',
        backgroundColor: Colors.redAccent,
        icon: Icons.error_outline_rounded,
      );
      return;
    }
    if (widget.tool['id'] == 'header-footer' &&
        _headerTextController.text.trim().isEmpty &&
        _footerTextController.text.trim().isEmpty) {
      showCustomSnackBar(
        context: context,
        message: 'Please enter at least Header or Footer text.',
        backgroundColor: Colors.redAccent,
        icon: Icons.error_outline_rounded,
      );
      return;
    }

    await _ensureBackendAwake();
    if (!mounted) return;

    if (_saveKeyPermanently && apiKey.isNotEmpty) {
      try {
        final prefs = await SharedPreferences.getInstance();
        await prefs.setString('gemini_api_key', apiKey);
        globalGeminiApiKey = apiKey;
      } catch (e) {
        debugPrint('SharedPreferences save error: $e');
      }
    }

    if (widget.tool['id'] == 'protect' && _protectPasswordController.text.trim().isEmpty) {
      if (!mounted) return;
      showCustomSnackBar(
        context: context,
        message: 'A password must be provided to protect this PDF.',
        backgroundColor: Colors.redAccent,
        icon: Icons.error_outline_rounded,
      );
      return;
    }

    if (widget.tool['id'] == 'unlock' && _protectPasswordController.text.trim().isEmpty) {
      if (!mounted) return;
      showCustomSnackBar(
        context: context,
        message: 'A password must be provided to unlock this PDF.',
        backgroundColor: Colors.redAccent,
        icon: Icons.error_outline_rounded,
      );
      return;
    }



    if (widget.tool['id'] == 'redact' && _redactTermController.text.trim().isEmpty) {
      if (!mounted) return;
      showCustomSnackBar(
        context: context,
        message: 'Please enter a term to redact from the PDF.',
        backgroundColor: Colors.redAccent,
        icon: Icons.error_outline_rounded,
      );
      return;
    }

    if (widget.tool['id'] == 'remove-pages' && _removePagesController.text.trim().isEmpty) {
      if (!mounted) return;
      showCustomSnackBar(
        context: context,
        message: 'Please enter page numbers to remove (e.g. 1,3,5).',
        backgroundColor: Colors.redAccent,
        icon: Icons.error_outline_rounded,
      );
      return;
    }

    if (widget.tool['id'] == 'extract-pages' && _extractPagesController.text.trim().isEmpty) {
      if (!mounted) return;
      showCustomSnackBar(
        context: context,
        message: 'Please enter page ranges to extract (e.g. 1-3,5).',
        backgroundColor: Colors.redAccent,
        icon: Icons.error_outline_rounded,
      );
      return;
    }

    if (widget.tool['id'] == 'compare' && _pickedFiles.length != 2) {
      if (!mounted) return;
      showCustomSnackBar(
        context: context,
        message: 'Please select exactly two PDF files to compare.',
        backgroundColor: Colors.redAccent,
        icon: Icons.error_outline_rounded,
      );
      return;
    }

    // AI key required check
    if ((widget.tool['id'] == 'ai_summarizer' || widget.tool['id'] == 'ocr') &&
        _keyController.text.trim().isEmpty) {
      if (!mounted) return;
      showCustomSnackBar(
        context: context,
        message: 'Groq API Key is required for this tool. Tap Settings to add your gsk_... key.',
        backgroundColor: const Color(0xFF7C3AED),
        icon: Icons.vpn_key_outlined,
        duration: const Duration(seconds: 5),
      );
      return;
    }

    // Protect PDF password required check (duplicate guard already above; kept for safety)
    if (widget.tool['id'] == 'protect' && _protectPasswordController.text.trim().isEmpty) {
      if (!mounted) return;
      showCustomSnackBar(
        context: context,
        message: 'Please enter a password to protect the PDF.',
        backgroundColor: Colors.redAccent,
        icon: Icons.lock_outline_rounded,
      );
      return;
    }

    // ── SEQUENTIAL MULTIPLE FILE COMPRESSION LOOP ──
    if (widget.tool['id'] == 'compress' && _pickedFiles.length > 1) {
      setState(() {
        _isProcessing = true;
        _progress = 0.1;
        _isCompleted = false;
        _responseDataBase64 = null;
        _processedFiles = [];
        _summaryText = null;
      });

      try {
        final List<Map<String, dynamic>> results = [];
        double totalOriginal = 0;
        double totalCompressed = 0;

        for (int i = 0; i < _pickedFiles.length; i++) {
          final platformFile = _pickedFiles[i];
          final uri = Uri.parse('${getBackendBaseUrl('compress')}/tools/compress');
          var request = http.MultipartRequest('POST', uri);

          final double originalSize = platformFile.size.toDouble();
          final double targetBytes = originalSize * (_compressionPercent / 100.0);
          final double targetKB = targetBytes / 1024.0;
          request.fields['targetSize'] = targetKB.toStringAsFixed(1);
          request.fields['targetUnit'] = 'KB';

          if (platformFile.bytes != null) {
            request.files.add(http.MultipartFile.fromBytes(
              'file',
              platformFile.bytes!,
              filename: platformFile.name,
              contentType: _getMediaType(platformFile.name),
            ));
          } else if (platformFile.path != null) {
            request.files.add(await http.MultipartFile.fromPath(
              'file',
              platformFile.path!,
              filename: platformFile.name,
              contentType: _getMediaType(platformFile.name),
            ));
          }

          var streamedResponse = await request.send();
          var response = await http.Response.fromStream(streamedResponse);

          if (response.statusCode == 200) {
            final resData = jsonDecode(response.body);
            final double compSize = resData['compressedSize'] != null
                ? (resData['compressedSize'] as num).toDouble()
                : originalSize * 0.5;
            totalOriginal += originalSize;
            totalCompressed += compSize;

            final dotIdx = platformFile.name.lastIndexOf('.');
            final base = dotIdx != -1 ? platformFile.name.substring(0, dotIdx) : platformFile.name;

            results.add({
              'fileName': '${base}_compressed.pdf',
              'fileData': resData['fileData'],
            });
          } else {
            throw Exception('Failed to compress ${platformFile.name}');
          }

          setState(() {
            _progress = 0.1 + (0.8 * (i + 1) / _pickedFiles.length);
          });
        }

        final reductionPct = (((totalOriginal - totalCompressed) / totalOriginal) * 100).toStringAsFixed(1);

        setState(() {
          _isProcessing = false;
          _isCompleted = true;
          _progress = 1.0;
          _processedFiles = results;
          _successMessage = 'Successfully compressed ${_pickedFiles.length} PDFs! Total reduction: ${(totalOriginal / 1024).toStringAsFixed(1)} KB → ${(totalCompressed / 1024).toStringAsFixed(1)} KB ($reductionPct% reduction).';
          _actionText = 'Download Compressed PDFs';
        });
      } catch (e) {
        setState(() {
          _isProcessing = false;
        });
        if (!mounted) return;
        showCustomSnackBar(
          context: context,
          message: 'Compression Failed: $e',
          backgroundColor: Colors.redAccent,
          icon: Icons.error_outline_rounded,
        );
      }
      return;
    }

    // ── STANDARD OPERATION REQUEST FLOW ──
    setState(() {
      _isProcessing = true;
      _isCompleted = false;
      _responseDataBase64 = null;
      _processedFiles = [];
      _summaryText = null;
    });
    _startProgressTimer(startValue: 0.1);

    try {
      final endpointMap = {
        'merge': 'merge',
        'split': 'split',
        'compress': 'compress',
        'protect': 'protect',
        'unlock': 'unlock',
        'ai_summarizer': 'ai-summarizer',
        'watermark': 'watermark',
        'page-numbers': 'page-numbers',
        'rotate': 'rotate',
        'remove-pages': 'remove-pages',
        'extract-pages': 'extract-pages',
        'organize-pdf': 'organize-pdf',
        'repair': 'repair',
        'pdf-to-jpg': 'pdf-to-jpg',
        'jpg-to-pdf': 'jpg-to-pdf',
        'ocr': 'ocr',
      };

      final endpoint = endpointMap[widget.tool['id']] ?? widget.tool['id'];
      final uri = Uri.parse('${getBackendBaseUrl(widget.tool['id'])}/tools/$endpoint');

      var request = http.MultipartRequest('POST', uri);
      if (apiKey.isNotEmpty) {
        request.headers['x-gemini-key'] = apiKey;
      }



      if (widget.tool['id'] == 'compress') {
        final double originalSize = _pickedFiles.isNotEmpty ? _pickedFiles[0].size.toDouble() : 0.0;
        final double targetBytes = originalSize * (_compressionPercent / 100.0);
        final double targetKB = targetBytes / 1024.0;
        request.fields['targetSize'] = targetKB.toStringAsFixed(1);
        request.fields['targetUnit'] = 'KB';
      }

      if (widget.tool['id'] == 'protect' || widget.tool['id'] == 'unlock') {
        request.fields['password'] = _protectPasswordController.text.trim();
      }

      if (widget.tool['id'] == 'split') {
        request.fields['splitMode'] = _splitMode;
        if (_splitMode == 'range') {
          request.fields['pageRanges'] = _splitPageRangesController.text.trim();
        }
      }

      if (widget.tool['id'] == 'watermark') {
        request.fields['watermarkText'] = _watermarkTextController.text.trim().isEmpty ? 'OmniPDF' : _watermarkTextController.text.trim();
        request.fields['opacity'] = _watermarkOpacity.toString();
        request.fields['fontSize'] = _watermarkFontSizeController.text.trim().isEmpty ? '40' : _watermarkFontSizeController.text.trim();
        request.fields['position'] = _watermarkPosition;
      }

      if (widget.tool['id'] == 'page-numbers') {
        request.fields['position'] = _pageNumPosition;
        request.fields['startNumber'] = _pageNumStartController.text.trim().isEmpty ? '1' : _pageNumStartController.text.trim();
        request.fields['prefix'] = _pageNumPrefixController.text;
      }

      if (widget.tool['id'] == 'rotate') {
        request.fields['angle'] = _rotateAngle;
        request.fields['pages'] = _rotatePagesController.text.trim().isEmpty ? 'all' : _rotatePagesController.text.trim();
      }

      if (widget.tool['id'] == 'remove-pages') {
        request.fields['pageNumbers'] = _removePagesController.text.trim();
      }

      if (widget.tool['id'] == 'extract-pages') {
        request.fields['pageRanges'] = _extractPagesController.text.trim();
      }

      if (widget.tool['id'] == 'organize-pdf') {
        request.fields['pageOrder'] = _organizeMode == 'custom'
            ? _organizePagesController.text.trim()
            : _organizeMode;
      }

      if (widget.tool['id'] == 'crop') {
        request.fields['left'] = _cropLeftController.text.trim().isEmpty ? '10' : _cropLeftController.text.trim();
        request.fields['top'] = _cropTopController.text.trim().isEmpty ? '10' : _cropTopController.text.trim();
        request.fields['right'] = _cropRightController.text.trim().isEmpty ? '10' : _cropRightController.text.trim();
        request.fields['bottom'] = _cropBottomController.text.trim().isEmpty ? '10' : _cropBottomController.text.trim();
      }


      if (widget.tool['id'] == 'sign') {
        request.fields['signatureText'] = _signatureTextController.text.trim().isEmpty ? 'Signed by OmniPDF' : _signatureTextController.text.trim();
        request.fields['signaturePosition'] = _signPosition;
        request.fields['signaturePages'] = _signPages;
        request.fields['includeDate'] = _signIncludeDate ? 'true' : 'false';
      }

      if (widget.tool['id'] == 'redact') {
        request.fields['term'] = _redactTermController.text.trim();
      }

      if (widget.tool['id'] == 'header-footer') {
        request.fields['headerText'] = _headerTextController.text.trim();
        request.fields['footerText'] = _footerTextController.text.trim();
        request.fields['fontSize'] = _hfFontSizeController.text.trim().isEmpty ? '10' : _hfFontSizeController.text.trim();
      }

      if (widget.tool['id'] == 'resize-pdf') {
        request.fields['targetSize'] = _resizeTargetSize;
      }

      if (widget.tool['id'] == 'translate-pdf') {
        request.fields['targetLang'] = _translateLang;
      }

      if (widget.tool['id'] == 'chat-pdf') {
        request.fields['question'] = _chatQuestionController.text.trim();
      }

      if (widget.tool['id'] == 'html-to-pdf' && _htmlUrlController.text.trim().isNotEmpty) {
        request.fields['url'] = _htmlUrlController.text.trim();
      }

      // Preparing files...

      // Add file(s)
      if (widget.tool['id'] == 'compare') {
        for (int i = 0; i < 2; i++) {
          final platformFile = _pickedFiles[i];
          final fieldName = 'file${i + 1}';
          if (platformFile.bytes != null) {
            request.files.add(http.MultipartFile.fromBytes(
              fieldName,
              platformFile.bytes!,
              filename: platformFile.name,
              contentType: _getMediaType(platformFile.name),
            ));
          } else if (platformFile.path != null) {
            request.files.add(await http.MultipartFile.fromPath(
              fieldName,
              platformFile.path!,
              filename: platformFile.name,
              contentType: _getMediaType(platformFile.name),
            ));
          }
        }
      } else {
        final isMultiple = widget.tool['id'] == 'merge' || widget.tool['id'] == 'jpg-to-pdf';
        for (var platformFile in _pickedFiles) {
          if (platformFile.bytes != null) {
            request.files.add(http.MultipartFile.fromBytes(
              isMultiple ? 'files' : 'file',
              platformFile.bytes!,
              filename: platformFile.name,
              contentType: _getMediaType(platformFile.name),
            ));
          } else if (platformFile.path != null) {
            request.files.add(await http.MultipartFile.fromPath(
              isMultiple ? 'files' : 'file',
              platformFile.path!,
              filename: platformFile.name,
              contentType: _getMediaType(platformFile.name),
            ));
          }
        }
      }

      // Sending request...

      // Send with 90-second timeout
      final streamedResponse = await request.send().timeout(
        const Duration(seconds: 90),
        onTimeout: () {
          throw Exception('Server is taking longer than expected. Please try again — the server may be waking up (free tier).');
        },
      );
      var response = await http.Response.fromStream(streamedResponse);
      if (!mounted) return;

      if (response.statusCode == 200) {
        final resData = jsonDecode(response.body);
        _stopProgressTimer();
        setState(() {
          _progress = 1.0;
        });

        // Small delay to let the user see the 100% complete state
        await Future.delayed(const Duration(milliseconds: 800));
        if (!mounted) return;

        setState(() {
          _isProcessing = false;
          _isCompleted = true;

          if (widget.tool['id'] == 'ai_summarizer' || widget.tool['id'] == 'ocr') {
            _summaryText = resData['summary'] ?? 'No text returned.';
            _responseDataBase64 = resData['fileData'];
            _successMessage = widget.tool['id'] == 'ocr'
                ? 'Your PDF has been OCR-processed successfully!'
                : 'Your PDF has been summarized successfully using Groq AI!';
            _actionText = widget.tool['id'] == 'ocr'
                ? 'Download OCR PDF'
                : 'Download Summary PDF';
          } else if (widget.tool['id'] == 'split') {
            if (resData['files'] != null) {
              _processedFiles = List<Map<String, dynamic>>.from(resData['files']);
            }
            _successMessage = 'Your PDF has been split successfully!';
            _actionText = 'Download Split PDFs';
          } else {
            _responseDataBase64 = resData['fileData'];
            _successMessage = resData['message'] ?? 'Your PDF has been processed successfully!';
            
            // Map corresponding action text
            final actionTextMap = {
              'merge': 'Download Merged PDF',
              'compress': 'Download Compressed PDF',
              'protect': 'Download Protected PDF',
              'unlock': 'Download Unlocked PDF',
              'watermark': 'Download Watermarked PDF',
              'page-numbers': 'Download Numbered PDF',
              'rotate': 'Download Rotated PDF',
              'remove-pages': 'Download Cleaned PDF',
              'extract-pages': 'Download Extracted PDF',
              'organize-pdf': 'Download Organized PDF',
              'repair': 'Download Repaired PDF',
              'pdf-to-jpg': 'Download Images ZIP',
              'jpg-to-pdf': 'Download Converted PDF',
              'word-to-pdf': 'Download Converted PDF',
              'powerpoint-to-pdf': 'Download Converted PDF',
              'excel-to-pdf': 'Download Converted PDF',
              'html-to-pdf': 'Download Converted PDF',
              'pdf-to-word': 'Download Word Doc',
              'pdf-to-powerpoint': 'Download PowerPoint',
              'pdf-to-excel': 'Download Excel Sheet',
              'pdf-to-pdfa': 'Download PDF/A Archive',
              'crop': 'Download Cropped PDF',
              'pdf-forms': 'Download Flattened PDF',
              'sign': 'Download Signed PDF',
              'redact': 'Download Redacted PDF',
              'compare': 'Download Comparison Report',
            };
            _actionText = actionTextMap[widget.tool['id']] ?? 'Download Processed PDF';
          }
        });
      } else {
        _stopProgressTimer();
        setState(() {
          _isProcessing = false;
          _progress = 0.0;
        });
        String errMsg = 'Request failed.';
        try {
          final errData = jsonDecode(response.body);
          errMsg = errData['message'] ?? errData['error'] ?? errMsg;
        } catch (_) {}
        showCustomSnackBar(
          context: context,
          message: 'Error: $errMsg',
          backgroundColor: Colors.redAccent,
          icon: Icons.error_outline_rounded,
        );
      }
    } catch (e) {
      _stopProgressTimer();
      setState(() {
        _isProcessing = false;
        _progress = 0.0;
      });
      if (!mounted) return;
      String friendlyError;
      final eStr = e.toString();
      if (eStr.contains('SocketException') || eStr.contains('NetworkException') || eStr.contains('Failed host lookup')) {
        friendlyError = 'No internet connection. Please check your network and try again.';
      } else if (eStr.contains('TimeoutException') || eStr.contains('taking longer')) {
        friendlyError = 'Server is taking longer than expected. It may be waking up — please wait 30 seconds and try again.';
      } else if (eStr.contains('Connection refused') || eStr.contains('Connection reset')) {
        friendlyError = 'Could not connect to the server. Please try again shortly.';
      } else {
        friendlyError = eStr.replaceAll('Exception: ', '');
      }
      showCustomSnackBar(
        context: context,
        message: friendlyError,
        backgroundColor: Colors.redAccent,
        icon: Icons.wifi_off_rounded,
        duration: const Duration(seconds: 6),
      );
    }
  }

  Future<void> _saveBase64File(String base64Content, String defaultName) async {
    try {
      final Uint8List bytes = base64Decode(base64Content);

      if (Platform.isAndroid) {
        // Try native MethodChannel first
        try {
          const channel = MethodChannel('com.omnipdf.app/download');
          String mimeType = 'application/pdf';
          if (defaultName.endsWith('.zip')) {
            mimeType = 'application/zip';
          } else if (defaultName.endsWith('.docx')) {
            mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
          } else if (defaultName.endsWith('.pptx')) {
            mimeType = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
          } else if (defaultName.endsWith('.xlsx')) {
            mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
          } else if (defaultName.endsWith('.jpg') || defaultName.endsWith('.jpeg')) {
            mimeType = 'image/jpeg';
          }

          final String? savedPath = await channel.invokeMethod<String>('saveToDownloads', {
            'bytes': bytes,
            'fileName': defaultName,
            'mimeType': mimeType,
          });

          if (savedPath != null) {
            if (!mounted) return;
            showCustomSnackBar(
              context: context,
              message: 'Saved to: $savedPath',
              backgroundColor: Colors.green,
              icon: Icons.check_circle_outline_rounded,
              duration: const Duration(seconds: 5),
            );
            return; // Exit early if native save succeeded
          }
        } catch (nativeErr) {
          debugPrint('Native MethodChannel save failed: $nativeErr. Falling back to legacy storage...');
        }
      }

      // Legacy fallback (iOS and older Android/failing cases)
      if (Platform.isAndroid) {
        await Permission.storage.request();
      }

      Directory? dir;
      if (Platform.isAndroid) {
        dir = Directory('/storage/emulated/0/Download');
        if (!await dir.exists()) {
          if (!mounted) return;
          dir = await getExternalStorageDirectory();
        }
      } else {
        dir = await getApplicationDocumentsDirectory();
      }

      if (!mounted) return;
      if (dir == null) {
        throw Exception("Could not resolve local documents/download directory.");
      }

      final String filePath = '${dir.path}/$defaultName';
      final File file = File(filePath);
      await file.writeAsBytes(bytes);
      if (!mounted) return;

      showCustomSnackBar(
        context: context,
        message: 'Saved to: $filePath',
        backgroundColor: Colors.green,
        icon: Icons.check_circle_outline_rounded,
        duration: const Duration(seconds: 5),
      );
    } catch (e) {
      if (!mounted) return;
      showCustomSnackBar(
        context: context,
        message: 'Failed to save file: $e',
        backgroundColor: Colors.redAccent,
        icon: Icons.error_outline_rounded,
      );
    }
  }

  /// Beautiful full-screen loading overlay with animated spinner and progress
  Widget _buildLoadingOverlay() {
    final bool isPicking = _isPickingFile && !_isProcessing;
    String statusMsg;
    if (isPicking) {
      statusMsg = 'Preparing your file\u2026';
    } else if (_progress < 0.3) {
      statusMsg = 'Uploading file to server\u2026';
    } else if (_progress < 0.7) {
      statusMsg = 'Processing your PDF\u2026';
    } else {
      statusMsg = 'Finalizing & packaging result\u2026';
    }

    return Positioned.fill(
      child: Material(
        color: Colors.transparent,
        child: Container(
          color: const Color(0xFF080D1A).withValues(alpha: 0.88),
          child: Center(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 40.0),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  // Circular progress with icon/percentage in center
                  Stack(
                    alignment: Alignment.center,
                    children: [
                      SizedBox(
                        width: 100,
                        height: 100,
                        child: CircularProgressIndicator(
                          value: (!isPicking && _progress > 0) ? _progress : null,
                          strokeWidth: 5,
                          backgroundColor: const Color(0xFF1E293B),
                          valueColor: AlwaysStoppedAnimation<Color>(
                            widget.tool['color'] as Color? ?? const Color(0xFF3B82F6),
                          ),
                        ),
                      ),
                      if (!isPicking && _progress > 0)
                        Text(
                          '${(_progress * 100).toInt()}%',
                          style: TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.bold,
                            color: widget.tool['color'] as Color? ?? const Color(0xFF3B82F6),
                          ),
                        )
                      else
                        Icon(
                          widget.tool['icon'] as IconData? ?? Icons.picture_as_pdf_outlined,
                          size: 36,
                          color: widget.tool['color'] as Color? ?? const Color(0xFF3B82F6),
                        ),
                    ],
                  ),
                  const SizedBox(height: 32),
                  // Tool name
                  Text(
                    widget.tool['name'] as String? ?? 'Processing',
                    style: const TextStyle(
                      fontSize: 20,
                      fontWeight: FontWeight.bold,
                      color: Colors.white,
                      letterSpacing: 0.5,
                    ),
                  ),
                  const SizedBox(height: 10),
                  // Animated status message
                  AnimatedSwitcher(
                    duration: const Duration(milliseconds: 500),
                    child: Text(
                      statusMsg,
                      key: ValueKey(statusMsg),
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        fontSize: 14,
                        color: Color(0xFF94A3B8),
                        height: 1.4,
                      ),
                    ),
                  ),
                  const SizedBox(height: 28),
                  // Progress bar
                  ClipRRect(
                    borderRadius: BorderRadius.circular(8),
                    child: LinearProgressIndicator(
                      value: (!isPicking && _progress > 0) ? _progress : null,
                      minHeight: 8,
                      backgroundColor: const Color(0xFF1E293B),
                      valueColor: AlwaysStoppedAnimation<Color>(
                        widget.tool['color'] as Color? ?? const Color(0xFF3B82F6),
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    isPicking
                        ? 'Reading file contents\u2026'
                        : (_progress > 0
                            ? 'Step ${_progress < 0.35 ? 1 : _progress < 0.65 ? 2 : 3} of 3'
                            : 'Initializing\u2026'),
                    style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isAiRequired = ['ai_summarizer', 'ocr'].contains(widget.tool['id']);
    final isAiOptional = ['pdf-to-word', 'pdf-to-powerpoint', 'pdf-to-excel'].contains(widget.tool['id']);

    if (_isCompleted) {
      return PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, result) {
          if (didPop) return;
          setState(() {
            _isCompleted = false;
            _pickedFiles = [];
            _progress = 0.0;
            _summaryText = null;
            _responseDataBase64 = null;
            _processedFiles = [];
          });
          _detectPageCount();
        },
        child: Scaffold(
          appBar: AppBar(
            title: Text(widget.tool['name']),
            backgroundColor: const Color(0xFF0B1329),
          ),
          body: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24.0),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: Colors.green.withValues(alpha: 0.12),
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(
                      Icons.check_circle_outline_rounded,
                      color: Colors.green,
                      size: 80,
                    ),
                  ),
                  const SizedBox(height: 24),
                  Text(
                    '${widget.tool['name']} Completed!',
                    style: const TextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.bold,
                        color: Colors.white),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    _successMessage,
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                        fontSize: 15,
                        color: Color(0xFFCBD5E1),
                        fontWeight: FontWeight.w500),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Processed File(s): ${_pickedFiles.map((f) => f.name).join(', ')}',
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 12, color: Colors.grey),
                  ),
                  const SizedBox(height: 30),
                  if (_summaryText != null) ...[
                    Card(
                      color: const Color(0xFF1E293B),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                        side: BorderSide(color: Colors.white.withValues(alpha: 0.08)),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(16.0),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'AI Summary Results',
                              style: TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.bold,
                                  color: Color(0xFF60A5FA)),
                            ),
                            const SizedBox(height: 12),
                            Text(
                              _summaryText!,
                              style: const TextStyle(
                                  fontSize: 13,
                                  height: 1.5,
                                  color: Color(0xFFE2E8F0)),
                            ),
                            const SizedBox(height: 16),
                            ElevatedButton.icon(
                              onPressed: () {
                                Clipboard.setData(
                                    ClipboardData(text: _summaryText!));
                                showCustomSnackBar(
                                  context: context,
                                  message: 'Summary copied to clipboard!',
                                  backgroundColor: Colors.green,
                                  icon: Icons.check_circle_outline_rounded,
                                );
                              },
                              icon: const Icon(Icons.copy, size: 16),
                              label: const Text('Copy to Clipboard'),
                              style: ElevatedButton.styleFrom(
                                  minimumSize: const Size(double.infinity, 36)),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 20),
                  ],
                  if (_responseDataBase64 != null) ...[
                    ElevatedButton.icon(
                      onPressed: () {
                        String outputName = 'processed_${DateTime.now().millisecondsSinceEpoch}.pdf';
                        if (_pickedFiles.isNotEmpty) {
                          final original = _pickedFiles[0].name;
                          final dotIdx = original.lastIndexOf('.');
                          final base = dotIdx != -1 ? original.substring(0, dotIdx) : original;
                          String suffix = '_processed';
                          String ext = '.pdf';
                          if (widget.tool['id'] == 'merge') {
                            suffix = '_merged';
                          } else if (widget.tool['id'] == 'compress') {
                            suffix = '_compressed';
                          } else if (widget.tool['id'] == 'protect') {
                            suffix = '_protected';
                          } else if (widget.tool['id'] == 'rotate') {
                            suffix = '_rotated';
                          } else if (widget.tool['id'] == 'watermark') {
                            suffix = '_watermarked';
                          } else if (widget.tool['id'] == 'remove-pages') {
                            suffix = '_pages_removed';
                          } else if (widget.tool['id'] == 'extract-pages') {
                            suffix = '_extracted';
                          } else if (widget.tool['id'] == 'organize-pdf') {
                            suffix = '_organized';
                          } else if (widget.tool['id'] == 'repair') {
                            suffix = '_repaired';
                          } else if (widget.tool['id'] == 'pdf-to-jpg') {
                            suffix = '_images';
                            ext = '.zip';
                          } else if (widget.tool['id'] == 'jpg-to-pdf') {
                            suffix = '_converted';
                          } else if (widget.tool['id'] == 'word-to-pdf' ||
                                     widget.tool['id'] == 'powerpoint-to-pdf' ||
                                     widget.tool['id'] == 'excel-to-pdf' ||
                                     widget.tool['id'] == 'html-to-pdf') {
                            suffix = '_converted';
                            ext = '.pdf';
                          } else if (widget.tool['id'] == 'pdf-to-word') {
                            suffix = '_converted';
                            ext = '.docx';
                          } else if (widget.tool['id'] == 'pdf-to-powerpoint') {
                            suffix = '_converted';
                            ext = '.pptx';
                          } else if (widget.tool['id'] == 'pdf-to-excel') {
                            suffix = '_converted';
                            ext = '.xlsx';
                          } else if (widget.tool['id'] == 'pdf-to-pdfa') {
                            suffix = '_archive';
                            ext = '.pdf';
                          } else if (widget.tool['id'] == 'crop') {
                            suffix = '_cropped';
                          } else if (widget.tool['id'] == 'pdf-forms') {
                            suffix = '_flattened';
                          } else if (widget.tool['id'] == 'sign') {
                            suffix = '_signed';
                          } else if (widget.tool['id'] == 'redact') {
                            suffix = '_redacted';
                          } else if (widget.tool['id'] == 'compare') {
                            suffix = '_comparison';
                            ext = '.pdf';
                          }
                          outputName = '$base$suffix$ext';
                        }
                        _saveBase64File(_responseDataBase64!, outputName);
                      },
                      icon: const Icon(Icons.file_download_rounded),
                      label: Text(_actionText),
                      style: ElevatedButton.styleFrom(
                        minimumSize: const Size(double.infinity, 50),
                        backgroundColor: Colors.green,
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(8)),
                      ),
                    ),
                    const SizedBox(height: 20),
                  ],
                  if (_processedFiles.isNotEmpty) ...[
                    ..._processedFiles.map((f) {
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 12.0),
                        child: ElevatedButton.icon(
                          onPressed: () {
                            _saveBase64File(f['fileData'], f['fileName']);
                          },
                          icon: const Icon(Icons.file_download_rounded),
                          label: Text('Download ${f['fileName']}'),
                          style: ElevatedButton.styleFrom(
                            minimumSize: const Size(double.infinity, 48),
                            backgroundColor: Colors.green,
                            foregroundColor: Colors.white,
                            shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(8)),
                          ),
                        ),
                      );
                    }),
                    const SizedBox(height: 20),
                  ],
                  OutlinedButton(
                    onPressed: () {
                      setState(() {
                        _isCompleted = false;
                        _pickedFiles = [];
                        _progress = 0.0;
                        _summaryText = null;
                        _responseDataBase64 = null;
                        _processedFiles = [];
                      });
                      _detectPageCount();
                    },
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size(double.infinity, 50),
                      side: BorderSide(color: Colors.white.withValues(alpha: 0.15)),
                      shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(8)),
                    ),
                    child: const Text('Process Another File'),
                  ),
                  const SizedBox(height: 12),
                  TextButton(
                    onPressed: () {
                      Navigator.pop(context);
                    },
                    child: const Text('Back to Dashboard',
                        style: TextStyle(color: Colors.blueAccent)),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    final baseWidget = Scaffold(
      appBar: AppBar(
        title: Text(widget.tool['name']),
      ),
      body: _pickedFiles.isEmpty
          ? Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(horizontal: 24.0, vertical: 40.0),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    Icon(
                      widget.tool['icon'],
                      size: 80,
                      color: widget.tool['color'],
                    ),
                    const SizedBox(height: 24),
                    Text(
                      widget.tool['name'],
                      style: const TextStyle(
                          fontSize: 22,
                          fontWeight: FontWeight.bold,
                          color: Colors.white),
                    ),
                    const SizedBox(height: 12),
                    Text(
                      widget.tool['desc'],
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        color: Colors.grey,
                        fontSize: 14,
                        height: 1.4,
                      ),
                    ),
                    const SizedBox(height: 36),
                    ElevatedButton.icon(
                      onPressed: _pickFiles,
                      icon: const Icon(Icons.file_upload_outlined),
                      label: Text(widget.tool['id'] == 'merge' || widget.tool['id'] == 'jpg-to-pdf'
                          ? (widget.tool['id'] == 'jpg-to-pdf' ? 'Pick Images' : 'Pick PDF Documents')
                          : 'Pick PDF Document'),
                      style: FilledButton.styleFrom(
                        minimumSize: const Size(240, 52),
                      ),
                    ),
                    if (widget.tool['id'] == 'html-to-pdf') ...[
                      const SizedBox(height: 24),
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(16.0),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              const Text(
                                'Or Convert Website URL to PDF',
                                style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                              ),
                              const SizedBox(height: 10),
                              TextField(
                                controller: _htmlUrlController,
                                keyboardType: TextInputType.url,
                                decoration: const InputDecoration(
                                  labelText: 'Website URL',
                                  hintText: 'https://example.com',
                                ),
                              ),
                              const SizedBox(height: 12),
                              FilledButton.icon(
                                onPressed: _isProcessing ? null : _runOperation,
                                icon: const Icon(Icons.language),
                                label: Text(_isProcessing ? 'Converting...' : 'Convert URL to PDF'),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            )
          : SingleChildScrollView(
              padding: const EdgeInsets.all(20.0),
              child: Column(
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'Selected Files (${_pickedFiles.length})',
                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                  ),
                  Row(
                    children: [
                      if (['merge', 'jpg-to-pdf', 'compress'].contains(widget.tool['id']))
                        TextButton.icon(
                          onPressed: _pickFiles,
                          icon: const Icon(Icons.add, size: 16),
                          label: const Text('Add', style: TextStyle(fontSize: 12)),
                          style: TextButton.styleFrom(padding: EdgeInsets.zero),
                        ),
                      const SizedBox(width: 8),
                      TextButton.icon(
                        onPressed: () {
                          setState(() {
                            _pickedFiles.clear();
                          });
                          _detectPageCount();
                        },
                        icon: const Icon(Icons.clear, size: 16, color: Colors.redAccent),
                        label: const Text('Clear', style: TextStyle(fontSize: 12, color: Colors.redAccent)),
                        style: TextButton.styleFrom(padding: EdgeInsets.zero),
                      ),
                    ],
                  ),
                ],
              ),
              const SizedBox(height: 12),

              ListView.builder(
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                itemCount: _pickedFiles.length,
                itemBuilder: (context, index) {
                  final platformFile = _pickedFiles[index];
                  final sizeMB = (platformFile.size / (1024 * 1024)).toStringAsFixed(2);
                  final dotIdx = platformFile.name.lastIndexOf('.');
                  final fileExt = dotIdx != -1 ? platformFile.name.substring(dotIdx + 1).toUpperCase() : 'FILE';

                  Color fileColor = const Color(0xFF64748B); // Slate
                  if (fileExt == 'PDF') {
                    fileColor = const Color(0xFFEF4444); // Red
                  } else if (fileExt == 'DOCX' || fileExt == 'DOC') {
                    fileColor = const Color(0xFF2563EB); // Blue
                  } else if (fileExt == 'PPTX' || fileExt == 'PPT') {
                    fileColor = const Color(0xFFEA580C); // Orange
                  } else if (fileExt == 'XLSX' || fileExt == 'XLS') {
                    fileColor = const Color(0xFF16A34A); // Green
                  } else if (fileExt == 'HTML' || fileExt == 'HTM') {
                    fileColor = const Color(0xFFCA8A04); // Yellow
                  }

                  return Card(
                    color: const Color(0xFF1E293B),
                    margin: const EdgeInsets.only(bottom: 8),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                      side: BorderSide(color: Colors.white.withValues(alpha: 0.08)),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                      child: Row(
                        children: [
                          // Sequence Number Badge
                          Container(
                            width: 24,
                            height: 24,
                            decoration: BoxDecoration(
                              color: Colors.white.withValues(alpha: 0.08),
                              shape: BoxShape.circle,
                            ),
                            child: Center(
                              child: Text(
                                '${index + 1}',
                                style: const TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.bold,
                                  color: Color(0xFF94A3B8),
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 12),
                          // File Type Format Badge
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                            decoration: BoxDecoration(
                              color: fileColor,
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: Text(
                              fileExt,
                              style: const TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.bold,
                                color: Colors.white,
                              ),
                            ),
                          ),
                          const SizedBox(width: 12),
                          // File Details (Name & Size)
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  platformFile.name,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontSize: 13,
                                    fontWeight: FontWeight.bold,
                                    color: Color(0xFFF1F5F9),
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  '$sizeMB MB',
                                  style: const TextStyle(
                                    fontSize: 10,
                                    color: Colors.grey,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          // Delete button on the far right
                          IconButton(
                            icon: const Icon(
                              Icons.delete_outline_rounded,
                              size: 20,
                              color: Colors.redAccent,
                            ),
                            onPressed: () {
                              setState(() {
                                _pickedFiles.remove(platformFile);
                              });
                              _detectPageCount();
                            },
                          ),
                        ],
                      ),
                    ),
                  );
                },
              ),
              const SizedBox(height: 20),

              Card(
                color: const Color(0xFF1E293B),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(16),
                  side: BorderSide(color: Colors.white.withValues(alpha: 0.08)),
                ),
                child: Theme(
                  data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
                  child: ExpansionTile(
                    initiallyExpanded: _isOptionsExpanded,
                    onExpansionChanged: (val) {
                      setState(() {
                        _isOptionsExpanded = val;
                      });
                    },
                    leading: const Icon(Icons.settings_suggest_rounded, color: Colors.blueAccent),
                    title: const Text(
                      'Changes Box (Settings)',
                      style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: Colors.white),
                    ),
                    subtitle: Text(
                      'Configure output options for this tool',
                      style: TextStyle(fontSize: 11, color: Colors.white.withValues(alpha: 0.5)),
                    ),
                    children: [
                      Padding(
                        padding: const EdgeInsets.only(left: 16, right: 16, bottom: 16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Divider(color: Colors.white12, height: 1, indent: 0, endIndent: 0),
                            const SizedBox(height: 12),
                            // AI Option settings panel
                            if (isAiRequired || isAiOptional) ...[
                              const Text(
                                'AI Option Settings',
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.bold,
                                  color: Color(0xFF60A5FA),
                                ),
                              ),
                              const SizedBox(height: 8),
                              TextField(
                                controller: _keyController,
                                obscureText: true,
                                onChanged: (val) async {
                                  final key = val.trim();
                                  globalGeminiApiKey = key;
                                  if (_saveKeyPermanently) {
                                    try {
                                      final prefs = await SharedPreferences.getInstance();
                                      await prefs.setString('gemini_api_key', key);
                                    } catch (e) {
                                      debugPrint('SharedPreferences save error: $e');
                                    }
                                  }
                                },
                                decoration: const InputDecoration(
                                  labelText: 'Groq API Key',
                                  hintText: 'gsk_...',
                                  labelStyle: TextStyle(fontSize: 12, color: Colors.grey),
                                  border: OutlineInputBorder(),
                                  prefixIcon: Icon(Icons.vpn_key_rounded, size: 18),
                                  contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                ),
                              ),
                              const SizedBox(height: 8),
                              Row(
                                children: [
                                  SizedBox(
                                    height: 20,
                                    width: 20,
                                    child: Checkbox(
                                      value: _saveKeyPermanently,
                                      activeColor: Colors.blueAccent,
                                      onChanged: (val) async {
                                        setState(() {
                                          _saveKeyPermanently = val ?? false;
                                        });
                                        if (_saveKeyPermanently) {
                                          final prefs = await SharedPreferences.getInstance();
                                          await prefs.setString('gemini_api_key', _keyController.text.trim());
                                        } else {
                                          final prefs = await SharedPreferences.getInstance();
                                          await prefs.remove('gemini_api_key');
                                        }
                                      },
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                  const Text(
                                    'Save API Key permanently on this device',
                                    style: TextStyle(fontSize: 11, color: Colors.grey),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              Text(
                                isAiRequired
                                    ? '* This tool requires a Groq API Key (gsk_...) to function.'
                                    : '* Groq AI is optional here. Leave empty to use direct conversion.',
                                style: TextStyle(
                                  fontSize: 10,
                                  fontStyle: FontStyle.italic,
                                  color: isAiRequired ? Colors.amberAccent : Colors.grey,
                                ),
                              ),

                              const SizedBox(height: 16),
                            ],

                            // Protect PDF configuration panel
                            if (widget.tool['id'] == 'protect') ...[
                              const Text(
                                'Protection Settings',
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                              ),
                              const SizedBox(height: 8),
                              TextField(
                                controller: _protectPasswordController,
                                obscureText: _obscurePassword,
                                decoration: InputDecoration(
                                  labelText: 'Password to Encrypt PDF',
                                  labelStyle: const TextStyle(fontSize: 12, color: Colors.grey),
                                  border: const OutlineInputBorder(),
                                  prefixIcon: const Icon(Icons.lock_rounded, size: 18),
                                  contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                  suffixIcon: IconButton(
                                    icon: Icon(
                                      _obscurePassword ? Icons.visibility_off_rounded : Icons.visibility_rounded,
                                      size: 18,
                                      color: Colors.grey,
                                    ),
                                    onPressed: () {
                                      setState(() {
                                        _obscurePassword = !_obscurePassword;
                                      });
                                    },
                                  ),
                                ),
                              ),
                              const SizedBox(height: 16),
                            ],

                            // Unlock PDF configuration panel
                            if (widget.tool['id'] == 'unlock') ...[
                              const Text(
                                'Unlock Settings',
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                              ),
                              const SizedBox(height: 8),
                              TextField(
                                controller: _protectPasswordController,
                                obscureText: _obscurePassword,
                                decoration: InputDecoration(
                                  labelText: 'PDF Password to Unlock',
                                  labelStyle: const TextStyle(fontSize: 12, color: Colors.grey),
                                  border: const OutlineInputBorder(),
                                  prefixIcon: const Icon(Icons.lock_open_rounded, size: 18),
                                  contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                  suffixIcon: IconButton(
                                    icon: Icon(
                                      _obscurePassword ? Icons.visibility_off_rounded : Icons.visibility_rounded,
                                      size: 18,
                                      color: Colors.grey,
                                    ),
                                    onPressed: () {
                                      setState(() {
                                        _obscurePassword = !_obscurePassword;
                                      });
                                    },
                                  ),
                                ),
                              ),
                              const SizedBox(height: 16),
                            ],

                            // Compress PDF configuration panel
                            if (widget.tool['id'] == 'compress') ...[
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  const Text(
                                    'Compression Level',
                                    style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                                  ),
                                  Text(
                                    '${_compressionPercent.toInt()}% (${((_pickedFiles.isNotEmpty ? _pickedFiles[0].size : 0) * (_compressionPercent / 100) / 1024).toStringAsFixed(0)} KB)',
                                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 4),
                              Slider(
                                min: 10.0,
                                max: 90.0,
                                divisions: 8,
                                value: _compressionPercent,
                                activeColor: Colors.blueAccent,
                                inactiveColor: const Color(0xFF0F172A),
                                onChanged: (double val) {
                                  setState(() {
                                    _compressionPercent = val;
                                  });
                                },
                              ),
                              const Padding(
                                padding: EdgeInsets.symmetric(horizontal: 8.0),
                                child: Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                  children: [
                                    Text('High (10%)', style: TextStyle(fontSize: 9, color: Colors.grey)),
                                    Text('Medium (50%)', style: TextStyle(fontSize: 9, color: Colors.grey)),
                                    Text('Low (90%)', style: TextStyle(fontSize: 9, color: Colors.grey)),
                                  ],
                                ),
                              ),
                              const SizedBox(height: 16),
                            ],

                            // Split PDF configuration panel
                            if (widget.tool['id'] == 'split') ...[
                              const Text(
                                'Split Settings',
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                              ),
                              const SizedBox(height: 8),
                              DropdownButtonFormField<String>(
                                initialValue: _splitMode,
                                isExpanded: true,
                                dropdownColor: const Color(0xFF1E293B),
                                borderRadius: BorderRadius.circular(12),
                                elevation: 8,
                                icon: const Icon(Icons.keyboard_arrow_down_rounded, color: Color(0xFF60A5FA)),
                                style: const TextStyle(fontSize: 13, color: Colors.white, fontWeight: FontWeight.w500),
                                decoration: InputDecoration(
                                  labelText: 'Split Mode',
                                  labelStyle: const TextStyle(fontSize: 12, color: Color(0xFF94A3B8)),
                                  filled: true,
                                  fillColor: const Color(0xFF0F172A),
                                  enabledBorder: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(12),
                                    borderSide: const BorderSide(color: Color(0xFF334155)),
                                  ),
                                  focusedBorder: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(12),
                                    borderSide: const BorderSide(color: Color(0xFF3B82F6), width: 1.5),
                                  ),
                                  contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                                ),
                                items: const [
                                  DropdownMenuItem(value: 'all', child: Text('Every Page (one PDF per page)')),
                                  DropdownMenuItem(value: 'half', child: Text('Split in Half (2 parts)')),
                                  DropdownMenuItem(value: 'range', child: Text('Custom Page Ranges')),
                                ],
                                onChanged: (val) {
                                  if (val != null) setState(() { _splitMode = val; });
                                },
                              ),
                              if (_splitMode == 'range') ...[
                                const SizedBox(height: 8),
                                TextField(
                                  controller: _splitPageRangesController,
                                  decoration: const InputDecoration(
                                    labelText: 'Page Ranges (e.g. 1-3,4-6,7)',
                                    labelStyle: TextStyle(fontSize: 12, color: Colors.grey),
                                    border: OutlineInputBorder(),
                                    contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                  ),
                                ),
                              ],
                              const SizedBox(height: 16),
                            ],

                            // Rotate PDF configuration panel
                            if (widget.tool['id'] == 'rotate') ...[
                              const Text(
                                'Rotation Settings',
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                              ),
                              const SizedBox(height: 8),
                              DropdownButtonFormField<String>(
                                initialValue: _rotateAngle,
                                isExpanded: true,
                                dropdownColor: const Color(0xFF1E293B),
                                borderRadius: BorderRadius.circular(12),
                                elevation: 8,
                                icon: const Icon(Icons.keyboard_arrow_down_rounded, color: Color(0xFF60A5FA)),
                                style: const TextStyle(fontSize: 13, color: Colors.white, fontWeight: FontWeight.w500),
                                decoration: InputDecoration(
                                  labelText: 'Rotation Angle',
                                  labelStyle: const TextStyle(fontSize: 12, color: Color(0xFF94A3B8)),
                                  filled: true,
                                  fillColor: const Color(0xFF0F172A),
                                  enabledBorder: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(12),
                                    borderSide: const BorderSide(color: Color(0xFF334155)),
                                  ),
                                  focusedBorder: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(12),
                                    borderSide: const BorderSide(color: Color(0xFF3B82F6), width: 1.5),
                                  ),
                                  contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                                ),
                                items: const [
                                  DropdownMenuItem(value: '90', child: Text('90° Clockwise')),
                                  DropdownMenuItem(value: '180', child: Text('180° (Flip)')),
                                  DropdownMenuItem(value: '270', child: Text('270° Clockwise')),
                                ],
                                onChanged: (val) {
                                  if (val != null) setState(() { _rotateAngle = val; });
                                },
                              ),
                              const SizedBox(height: 8),
                              TextField(
                                controller: _rotatePagesController,
                                decoration: const InputDecoration(
                                  labelText: 'Pages to Rotate (e.g. all, 1,3,5)',
                                  labelStyle: TextStyle(fontSize: 12, color: Colors.grey),
                                  border: OutlineInputBorder(),
                                  contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                  helperText: 'Leave blank or enter "all" to rotate every page.',
                                  helperStyle: TextStyle(fontSize: 10),
                                ),
                              ),
                              const SizedBox(height: 16),
                            ],

                            // Remove Pages configuration panel
                            if (widget.tool['id'] == 'remove-pages') ...[
                              const Text(
                                'Remove Pages Settings',
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                              ),
                              const SizedBox(height: 8),
                              TextField(
                                controller: _removePagesController,
                                keyboardType: TextInputType.text,
                                decoration: const InputDecoration(
                                  labelText: 'Pages to Remove (e.g. 1,3,5)',
                                  labelStyle: TextStyle(fontSize: 12, color: Colors.grey),
                                  border: OutlineInputBorder(),
                                  contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                  helperText: 'Enter comma-separated 1-indexed page numbers.',
                                  helperStyle: TextStyle(fontSize: 10),
                                ),
                              ),
                              const SizedBox(height: 16),
                            ],

                            // Extract Pages configuration panel
                            if (widget.tool['id'] == 'extract-pages') ...[
                              const Text(
                                'Extract Pages Settings',
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                              ),
                              const SizedBox(height: 8),
                              TextField(
                                controller: _extractPagesController,
                                keyboardType: TextInputType.text,
                                decoration: const InputDecoration(
                                  labelText: 'Page Ranges (e.g. 1-3,5,7-9)',
                                  labelStyle: TextStyle(fontSize: 12, color: Colors.grey),
                                  border: OutlineInputBorder(),
                                  contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                  helperText: 'Ranges like 1-3 and single pages like 5 are both accepted.',
                                  helperStyle: TextStyle(fontSize: 10),
                                ),
                              ),
                              const SizedBox(height: 16),
                            ],

                            // Watermark PDF configuration panel
                            if (widget.tool['id'] == 'watermark') ...[
                              const Text(
                                'Watermark Settings',
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                              ),
                              const SizedBox(height: 8),
                              TextField(
                                controller: _watermarkTextController,
                                decoration: const InputDecoration(
                                  labelText: 'Watermark Text',
                                  border: OutlineInputBorder(),
                                  contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                ),
                              ),
                              const SizedBox(height: 8),
                              TextField(
                                controller: _watermarkFontSizeController,
                                keyboardType: TextInputType.number,
                                decoration: const InputDecoration(
                                  labelText: 'Font Size',
                                  border: OutlineInputBorder(),
                                  contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                ),
                              ),
                              const SizedBox(height: 8),
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  const Text('Opacity', style: TextStyle(fontSize: 12, color: Colors.grey)),
                                  Text('${(_watermarkOpacity * 100).toInt()}%', style: const TextStyle(fontWeight: FontWeight.bold, color: Colors.blueAccent, fontSize: 12)),
                                ],
                              ),
                              Slider(
                                min: 0.05,
                                max: 1.0,
                                value: _watermarkOpacity,
                                onChanged: (val) {
                                  setState(() { _watermarkOpacity = val; });
                                },
                              ),
                              const SizedBox(height: 8),
                              DropdownButtonFormField<String>(
                                initialValue: _watermarkPosition,
                                isExpanded: true,
                                dropdownColor: const Color(0xFF1E293B),
                                borderRadius: BorderRadius.circular(12),
                                elevation: 8,
                                icon: const Icon(Icons.keyboard_arrow_down_rounded, color: Color(0xFF60A5FA)),
                                style: const TextStyle(fontSize: 13, color: Colors.white, fontWeight: FontWeight.w500),
                                decoration: InputDecoration(
                                  labelText: 'Position Placement',
                                  labelStyle: const TextStyle(fontSize: 12, color: Color(0xFF94A3B8)),
                                  filled: true,
                                  fillColor: const Color(0xFF0F172A),
                                  enabledBorder: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(12),
                                    borderSide: const BorderSide(color: Color(0xFF334155)),
                                  ),
                                  focusedBorder: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(12),
                                    borderSide: const BorderSide(color: Color(0xFF3B82F6), width: 1.5),
                                  ),
                                  contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                                ),
                                items: const [
                                  DropdownMenuItem(value: 'center', child: Text('Center (rotated 45°)')),
                                  DropdownMenuItem(value: 'top-left', child: Text('Top Left (horizontal)')),
                                  DropdownMenuItem(value: 'top-center', child: Text('Top Center (horizontal)')),
                                  DropdownMenuItem(value: 'top-right', child: Text('Top Right (horizontal)')),
                                  DropdownMenuItem(value: 'bottom-left', child: Text('Bottom Left (horizontal)')),
                                  DropdownMenuItem(value: 'bottom-center', child: Text('Bottom Center (horizontal)')),
                                  DropdownMenuItem(value: 'bottom-right', child: Text('Bottom Right (horizontal)')),
                                ],
                                onChanged: (val) {
                                  if (val != null) setState(() { _watermarkPosition = val; });
                                },
                              ),
                              const SizedBox(height: 16),
                            ],

                            // Page Numbers configuration panel
                            if (widget.tool['id'] == 'page-numbers') ...[
                              const Text(
                                'Page Numbering Settings',
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                              ),
                              const SizedBox(height: 8),
                              DropdownButtonFormField<String>(
                                initialValue: _pageNumPosition,
                                isExpanded: true,
                                dropdownColor: const Color(0xFF1E293B),
                                borderRadius: BorderRadius.circular(12),
                                elevation: 8,
                                icon: const Icon(Icons.keyboard_arrow_down_rounded, color: Color(0xFF60A5FA)),
                                style: const TextStyle(fontSize: 13, color: Colors.white, fontWeight: FontWeight.w500),
                                decoration: InputDecoration(
                                  labelText: 'Position',
                                  labelStyle: const TextStyle(fontSize: 12, color: Color(0xFF94A3B8)),
                                  filled: true,
                                  fillColor: const Color(0xFF0F172A),
                                  enabledBorder: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(12),
                                    borderSide: const BorderSide(color: Color(0xFF334155)),
                                  ),
                                  focusedBorder: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(12),
                                    borderSide: const BorderSide(color: Color(0xFF3B82F6), width: 1.5),
                                  ),
                                  contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                                ),
                                items: const [
                                  DropdownMenuItem(value: 'bottom-center', child: Text('Bottom Center')),
                                  DropdownMenuItem(value: 'bottom-left', child: Text('Bottom Left')),
                                  DropdownMenuItem(value: 'bottom-right', child: Text('Bottom Right')),
                                  DropdownMenuItem(value: 'top-center', child: Text('Top Center')),
                                  DropdownMenuItem(value: 'top-left', child: Text('Top Left')),
                                  DropdownMenuItem(value: 'top-right', child: Text('Top Right')),
                                ],
                                onChanged: (val) {
                                  if (val != null) setState(() { _pageNumPosition = val; });
                                },
                              ),
                              const SizedBox(height: 8),
                              TextField(
                                controller: _pageNumStartController,
                                keyboardType: TextInputType.number,
                                decoration: const InputDecoration(
                                  labelText: 'Start Number',
                                  border: OutlineInputBorder(),
                                  contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                ),
                              ),
                              const SizedBox(height: 8),
                              TextField(
                                controller: _pageNumPrefixController,
                                decoration: const InputDecoration(
                                  labelText: 'Prefix (e.g. Page )',
                                  border: OutlineInputBorder(),
                                  contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                ),
                              ),
                              const SizedBox(height: 16),
                            ],

                            // Organize PDF options panel
                            if (widget.tool['id'] == 'organize-pdf') ...[
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  const Text(
                                    'Page Order Settings',
                                    style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                                  ),
                                  if (_pageCount != null)
                                    Text(
                                      'Detected $_pageCount pages',
                                      style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: Colors.amberAccent),
                                    ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              DropdownButtonFormField<String>(
                                initialValue: _organizeMode,
                                isExpanded: true,
                                dropdownColor: const Color(0xFF1E293B),
                                borderRadius: BorderRadius.circular(12),
                                elevation: 8,
                                icon: const Icon(Icons.keyboard_arrow_down_rounded, color: Color(0xFF60A5FA)),
                                style: const TextStyle(fontSize: 13, color: Colors.white, fontWeight: FontWeight.w500),
                                decoration: InputDecoration(
                                  labelText: 'Organize Mode',
                                  labelStyle: const TextStyle(fontSize: 12, color: Color(0xFF94A3B8)),
                                  filled: true,
                                  fillColor: const Color(0xFF0F172A),
                                  enabledBorder: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(12),
                                    borderSide: const BorderSide(color: Color(0xFF334155)),
                                  ),
                                  focusedBorder: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(12),
                                    borderSide: const BorderSide(color: Color(0xFF3B82F6), width: 1.5),
                                  ),
                                  contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                                ),
                                items: [
                                  DropdownMenuItem(
                                    value: 'reverse',
                                    child: Text(_pageCount != null ? 'Down to Up ($_pageCount to 1)' : 'Down to Up (Reverse Pages)'),
                                  ),
                                  DropdownMenuItem(
                                    value: 'normal',
                                    child: Text(_pageCount != null ? 'Up to Down (1 to $_pageCount)' : 'Up to Down (Keep Order)'),
                                  ),
                                  const DropdownMenuItem(value: 'custom', child: Text('Custom Page Order')),
                                ],
                                onChanged: (val) {
                                  if (val != null) {
                                    setState(() { _organizeMode = val; });
                                  }
                                },
                              ),
                              if (_organizeMode == 'custom') ...[
                                const SizedBox(height: 8),
                                TextField(
                                  controller: _organizePagesController,
                                  decoration: InputDecoration(
                                    labelText: 'Custom Order (e.g. 3,1,2)',
                                    helperText: _pageCount != null ? 'Enter page indices in order for $_pageCount-page PDF' : 'e.g. 3,1,2',
                                    helperStyle: const TextStyle(fontSize: 10),
                                    border: const OutlineInputBorder(),
                                    contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                  ),
                                ),
                              ],
                              const SizedBox(height: 16),
                            ],

                            // Crop PDF options panel
                            if (widget.tool['id'] == 'crop') ...[
                              const Text(
                                'Crop Margins Settings',
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                              ),
                              const SizedBox(height: 8),
                              Row(
                                children: [
                                  Expanded(
                                    child: TextField(
                                      controller: _cropLeftController,
                                      keyboardType: TextInputType.number,
                                      decoration: const InputDecoration(
                                        labelText: 'Left (%)',
                                        border: OutlineInputBorder(),
                                        contentPadding: EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: TextField(
                                      controller: _cropTopController,
                                      keyboardType: TextInputType.number,
                                      decoration: const InputDecoration(
                                        labelText: 'Top (%)',
                                        border: OutlineInputBorder(),
                                        contentPadding: EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              Row(
                                children: [
                                  Expanded(
                                    child: TextField(
                                      controller: _cropRightController,
                                      keyboardType: TextInputType.number,
                                      decoration: const InputDecoration(
                                        labelText: 'Right (%)',
                                        border: OutlineInputBorder(),
                                        contentPadding: EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: TextField(
                                      controller: _cropBottomController,
                                      keyboardType: TextInputType.number,
                                      decoration: const InputDecoration(
                                        labelText: 'Bottom (%)',
                                        border: OutlineInputBorder(),
                                        contentPadding: EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 16),
                            ],



                            // Sign PDF configuration panel
                            if (widget.tool['id'] == 'sign') ...[
                              const Text(
                                'Signature Settings',
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                              ),
                              const SizedBox(height: 8),
                              TextField(
                                controller: _signatureTextController,
                                decoration: const InputDecoration(
                                  labelText: 'Signer Name',
                                  contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                ),
                              ),
                              const SizedBox(height: 10),
                              Row(
                                children: [
                                  Expanded(
                                    child: DropdownButtonFormField<String>(
                                      initialValue: _signPosition,
                                      decoration: const InputDecoration(labelText: 'Position', contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8)),
                                      items: const [
                                        DropdownMenuItem(value: 'bottom-right', child: Text('Bottom Right')),
                                        DropdownMenuItem(value: 'bottom-center', child: Text('Bottom Center')),
                                        DropdownMenuItem(value: 'bottom-left', child: Text('Bottom Left')),
                                      ],
                                      onChanged: (v) => setState(() => _signPosition = v ?? 'bottom-right'),
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: DropdownButtonFormField<String>(
                                      initialValue: _signPages,
                                      decoration: const InputDecoration(labelText: 'Apply To', contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8)),
                                      items: const [
                                        DropdownMenuItem(value: 'last', child: Text('Last Page')),
                                        DropdownMenuItem(value: 'first', child: Text('First Page')),
                                        DropdownMenuItem(value: 'all', child: Text('All Pages')),
                                      ],
                                      onChanged: (v) => setState(() => _signPages = v ?? 'last'),
                                    ),
                                  ),
                                ],
                              ),
                              CheckboxListTile(
                                value: _signIncludeDate,
                                onChanged: (v) => setState(() => _signIncludeDate = v ?? true),
                                title: const Text('Include signing date stamp', style: TextStyle(fontSize: 13)),
                                contentPadding: EdgeInsets.zero,
                                controlAffinity: ListTileControlAffinity.leading,
                              ),
                              const SizedBox(height: 10),
                            ],

                            // Header & Footer configuration panel
                            if (widget.tool['id'] == 'header-footer') ...[
                              const Text(
                                'Header & Footer Settings',
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                              ),
                              const SizedBox(height: 8),
                              TextField(
                                controller: _headerTextController,
                                decoration: const InputDecoration(
                                  labelText: 'Header Text (optional)',
                                  contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                ),
                              ),
                              const SizedBox(height: 10),
                              TextField(
                                controller: _footerTextController,
                                decoration: const InputDecoration(
                                  labelText: 'Footer Text (use {page} & {total})',
                                  contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                ),
                              ),
                              const SizedBox(height: 10),
                              TextField(
                                controller: _hfFontSizeController,
                                keyboardType: TextInputType.number,
                                decoration: const InputDecoration(
                                  labelText: 'Font Size (7–18 pt)',
                                  contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                ),
                              ),
                              const SizedBox(height: 16),
                            ],

                            // Resize to A4 configuration panel
                            if (widget.tool['id'] == 'resize-pdf') ...[
                              const Text(
                                'Target Page Size',
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                              ),
                              const SizedBox(height: 8),
                              DropdownButtonFormField<String>(
                                initialValue: _resizeTargetSize,
                                decoration: const InputDecoration(labelText: 'Page Format', contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8)),
                                items: const [
                                  DropdownMenuItem(value: 'a4-portrait', child: Text('A4 Portrait (595 x 842)')),
                                  DropdownMenuItem(value: 'a4-landscape', child: Text('A4 Landscape (842 x 595)')),
                                  DropdownMenuItem(value: 'letter-portrait', child: Text('US Letter Portrait')),
                                  DropdownMenuItem(value: 'letter-landscape', child: Text('US Letter Landscape')),
                                ],
                                onChanged: (v) => setState(() => _resizeTargetSize = v ?? 'a4-portrait'),
                              ),
                              const SizedBox(height: 16),
                            ],

                            // Translate PDF configuration panel
                            if (widget.tool['id'] == 'translate-pdf') ...[
                              const Text(
                                'Translation Language',
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                              ),
                              const SizedBox(height: 8),
                              DropdownButtonFormField<String>(
                                initialValue: _translateLang,
                                decoration: const InputDecoration(labelText: 'Target Language', contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8)),
                                items: const [
                                  DropdownMenuItem(value: 'Hindi', child: Text('Hindi')),
                                  DropdownMenuItem(value: 'Bengali', child: Text('Bengali')),
                                  DropdownMenuItem(value: 'English', child: Text('English')),
                                  DropdownMenuItem(value: 'Spanish', child: Text('Spanish')),
                                  DropdownMenuItem(value: 'French', child: Text('French')),
                                  DropdownMenuItem(value: 'German', child: Text('German')),
                                  DropdownMenuItem(value: 'Arabic', child: Text('Arabic')),
                                  DropdownMenuItem(value: 'Japanese', child: Text('Japanese')),
                                ],
                                onChanged: (v) => setState(() => _translateLang = v ?? 'Hindi'),
                              ),
                              const SizedBox(height: 16),
                            ],

                            // Chat with PDF configuration panel
                            if (widget.tool['id'] == 'chat-pdf') ...[
                              const Text(
                                'Ask PDF Question',
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                              ),
                              const SizedBox(height: 8),
                              TextField(
                                controller: _chatQuestionController,
                                maxLines: 3,
                                decoration: const InputDecoration(
                                  labelText: 'Your Question',
                                  hintText: 'e.g. What are the key takeaways?',
                                  contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                                ),
                              ),
                              const SizedBox(height: 16),
                            ],

                            // Redact PDF configuration panel
                            if (widget.tool['id'] == 'redact') ...[
                              const Text(
                                'Redaction Settings',
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF60A5FA)),
                              ),
                              const SizedBox(height: 8),
                              TextField(
                                controller: _redactTermController,
                                decoration: const InputDecoration(
                                  labelText: 'Text Term to Redact (e.g. Email or Name)',
                                  border: OutlineInputBorder(),
                                  contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                ),
                              ),
                              const SizedBox(height: 16),
                            ],
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 20),

              ElevatedButton(
                onPressed: _isProcessing ? null : _runOperation,
                style: ElevatedButton.styleFrom(
                  minimumSize: const Size(double.infinity, 52),
                  backgroundColor: Colors.green,
                  foregroundColor: Colors.white,
                  disabledBackgroundColor: Colors.green.withValues(alpha: 0.4),
                  disabledForegroundColor: Colors.white54,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                ),
                child: Text('⚡ ${widget.tool['name']}'),
              ),
              ],
            ),
          ),
    );

    // Full-screen loading overlay (file picking + processing)
    if (_isPickingFile || _isProcessing) {
      return Stack(
        children: [
          baseWidget,
          _buildLoadingOverlay(),
        ],
      );
    }
    return baseWidget;
  }
}

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  late final TextEditingController _keyController;

  @override
  void initState() {
    super.initState();
    _keyController = TextEditingController(text: globalGeminiApiKey);
  }

  @override
  void dispose() {
    _keyController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Groq AI Settings'),
        backgroundColor: const Color(0xFF0B1329),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(20.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Bring Your Own Key (BYOK) Configuration',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 8),
            const Text(
              'Provide your own Groq API key (gsk_... from console.groq.com). The key is stored locally on your device to run AI Summarizer, OCR, Translate, Chat, and smart PDF conversions.',
              style: TextStyle(color: Colors.grey),
            ),
            const SizedBox(height: 30),
            TextField(
              controller: _keyController,
              obscureText: true,
              decoration: const InputDecoration(
                labelText: 'Groq API Key',
                hintText: 'gsk_...',
                border: OutlineInputBorder(),
                prefixIcon: Icon(Icons.vpn_key_rounded),
              ),
            ),
            const SizedBox(height: 20),
            ElevatedButton(
              onPressed: () async {
                final BuildContext ctx = context;
                final apiKey = _keyController.text.trim();
                globalGeminiApiKey = apiKey;
                try {
                  final prefs = await SharedPreferences.getInstance();
                  await prefs.setString('gemini_api_key', apiKey);
                } catch (e) {
                  debugPrint("Failed to save API Key to SharedPreferences: $e");
                }
                if (!ctx.mounted) return;
                showCustomSnackBar(
                  context: ctx,
                  message: 'API Key saved permanently!',
                  backgroundColor: Colors.green,
                  icon: Icons.check_circle_outline_rounded,
                );
                Navigator.pop(ctx);
              },
              style: ElevatedButton.styleFrom(
                minimumSize: const Size(double.infinity, 50),
                backgroundColor: const Color(0xFF3B82F6),
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
              child: const Text('Save Key'),
            ),
          ],
        ),
      ),
    );
  }
}
