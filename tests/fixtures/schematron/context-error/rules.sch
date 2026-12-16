<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt2">
  <pattern>
    <rule context="chapter[xs:integer(@n) gt 0]">
      <assert test="@title">A numbered chapter needs a title.</assert>
    </rule>
    <rule context="chapter">
      <assert test="false()">Unnumbered chapters are not allowed.</assert>
    </rule>
  </pattern>
</schema>
