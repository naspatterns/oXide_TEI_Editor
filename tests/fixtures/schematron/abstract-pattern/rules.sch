<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron">
  <pattern abstract="true" id="requires">
    <rule context="$element">
      <assert test="$attribute">The <name/> element needs $attribute.</assert>
    </rule>
  </pattern>
  <pattern is-a="requires" id="chapter-title">
    <param name="element" value="chapter"/>
    <param name="attribute" value="@title"/>
  </pattern>
  <pattern is-a="requires" id="book-lang">
    <param name="element" value="book"/>
    <param name="attribute" value="@lang"/>
  </pattern>
</schema>
